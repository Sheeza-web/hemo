import { pool } from "../config/db.js";
import {
  emitPendingSocketNotifications,
  executeMatchingInTransaction,
} from "../utils/matchingEngine.js";
import { recordAuditLog } from "../utils/auditLog.js";

const VALID_BLOOD_GROUPS = new Set([
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-",
]);
const VALID_URGENCIES = new Set(["Normal", "Urgent", "Critical"]);
const VALID_STATUSES = new Set([
  "Active",
  "Fulfilled",
  "Cancelled",
  "Closed",
  "Expired",
]);

function getVerifiedHospitalOrgIds(user) {
  return (user.organizations || [])
    .filter((o) => o.type === "hospital" && o.status === "verified")
    .map((o) => o.id);
}

export const getHospitalRequests = async (req, res) => {
  try {
    const isAdmin = Boolean(req.user.is_admin);
    const orgIds = getVerifiedHospitalOrgIds(req.user);

    if (!isAdmin && orgIds.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Verified hospital organization membership required.",
      });
    }

    const { status, blood_group, urgency, facility_id } = req.query;
    const conditions = [];
    const params = [];

    if (!isAdmin) {
      conditions.push(
        `br.organization_id IN (${orgIds.map(() => "?").join(",")})`
      );
      params.push(...orgIds);
    } else {
      conditions.push(
        "(o.type = 'hospital' OR br.facility_id IS NOT NULL)"
      );
    }

    if (facility_id && /^\d+$/.test(String(facility_id))) {
      conditions.push("br.facility_id = ?");
      params.push(Number(facility_id));
    }

    if (status && VALID_STATUSES.has(status)) {
      conditions.push("br.status = ?");
      params.push(status);
    }

    if (blood_group && VALID_BLOOD_GROUPS.has(blood_group)) {
      conditions.push("br.blood_group = ?");
      params.push(blood_group);
    }

    if (urgency && VALID_URGENCIES.has(urgency)) {
      conditions.push("br.urgency = ?");
      params.push(urgency);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const [requests] = await pool.execute(
      `SELECT
         br.id,
         br.request_code,
         br.patient_user_id,
         u.name AS patient_name,
         u.phone AS patient_phone,
         br.organization_id,
         o.name AS organization_name,
         br.facility_id,
         f.name AS facility_name,
         br.blood_group,
         br.units_needed,
         br.urgency,
         br.status,
         br.verification_status,
         br.area_name,
         br.notes,
         br.expires_at,
         br.created_at,
         (SELECT COUNT(*) FROM donor_requests dr WHERE dr.request_id = br.id AND dr.response = 'Accepted') AS accepted_donors_count,
         (SELECT COUNT(*) FROM donor_requests dr WHERE dr.request_id = br.id AND dr.donation_status = 'Confirmed') AS confirmed_donations_count
       FROM blood_requests br
       INNER JOIN users u ON u.id = br.patient_user_id
       LEFT JOIN organizations o ON o.id = br.organization_id
       LEFT JOIN facilities f ON f.id = br.facility_id
       ${whereClause}
       ORDER BY br.created_at DESC, br.id DESC
       LIMIT 100`,
      params
    );

    const facConditions = ["f.is_active = 1", "f.facility_type = 'hospital'"];
    const facParams = [];
    if (!isAdmin) {
      facConditions.push(
        `f.organization_id IN (${orgIds.map(() => "?").join(",")})`
      );
      facParams.push(...orgIds);
    }
    const [facilities] = await pool.execute(
      `SELECT f.id, f.organization_id, f.name, f.area_name, f.phone
       FROM facilities f
       WHERE ${facConditions.join(" AND ")}
       ORDER BY f.name ASC`,
      facParams
    );

    const stats = {
      total_requests: requests.length,
      active: requests.filter((r) => r.status === "Active").length,
      critical_urgent: requests.filter(
        (r) =>
          r.status === "Active" &&
          (r.urgency === "Critical" || r.urgency === "Urgent")
      ).length,
      fulfilled: requests.filter((r) => r.status === "Fulfilled").length,
      confirmed_donations: requests.reduce(
        (sum, r) => sum + Number(r.confirmed_donations_count || 0),
        0
      ),
    };

    return res.status(200).json({
      success: true,
      facilities,
      requests,
      stats,
    });
  } catch (error) {
    console.error("Get hospital requests error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load hospital requests.",
    });
  }
};

export const getHospitalRequestMatches = async (req, res) => {
  try {
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid request ID.",
      });
    }

    const [reqRows] = await pool.execute(
      "SELECT id, organization_id FROM blood_requests WHERE id = ? LIMIT 1",
      [requestId]
    );

    if (!reqRows.length) {
      return res.status(404).json({
        success: false,
        message: "Blood request not found.",
      });
    }

    const target = reqRows[0];
    const orgIds = getVerifiedHospitalOrgIds(req.user);
    if (!req.user.is_admin && !orgIds.includes(target.organization_id)) {
      return res.status(403).json({
        success: false,
        message: "You do not have organization access to this request.",
      });
    }

    const [matches] = await pool.execute(
      `SELECT
         dr.id AS donor_request_id,
         dr.request_id,
         dr.distance_km,
         dr.response,
         dr.donation_status,
         dr.responded_at,
         dr.confirmed_at,
         dp.blood_group,
         dp.is_verified,
         dp.area_name,
         u.name AS donor_name,
         CASE WHEN dr.response = 'Accepted' THEN u.phone ELSE NULL END AS donor_phone
       FROM donor_requests dr
       INNER JOIN donor_profiles dp ON dp.id = dr.donor_profile_id
       INNER JOIN users u ON u.id = dp.user_id
       WHERE dr.request_id = ?
       ORDER BY FIELD(dr.response, 'Accepted', 'Pending', 'Declined', 'Expired'), dr.distance_km ASC`,
      [requestId]
    );

    return res.status(200).json({
      success: true,
      matches,
    });
  } catch (error) {
    console.error("Get hospital request matches error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load request matches.",
    });
  }
};

export const getHospitalReports = async (req, res) => {
  try {
    const isAdmin = Boolean(req.user.is_admin);
    const orgIds = getVerifiedHospitalOrgIds(req.user);

    if (!isAdmin && orgIds.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Verified hospital organization membership required.",
      });
    }

    const scopeWhere = isAdmin
      ? "WHERE br.organization_id IS NOT NULL"
      : `WHERE br.organization_id IN (${orgIds.map(() => "?").join(",")})`;
    const params = isAdmin ? [] : orgIds;

    const [byStatus] = await pool.execute(
      `SELECT br.status, COUNT(*) AS count
       FROM blood_requests br
       ${scopeWhere}
       GROUP BY br.status`,
      params
    );

    const [byBloodGroup] = await pool.execute(
      `SELECT br.blood_group, COUNT(*) AS requests_count, COALESCE(SUM(br.units_needed), 0) AS total_units
       FROM blood_requests br
       ${scopeWhere}
       GROUP BY br.blood_group
       ORDER BY requests_count DESC`,
      params
    );

    return res.status(200).json({
      success: true,
      reports: {
        by_status: byStatus,
        by_blood_group: byBloodGroup,
      },
    });
  } catch (error) {
    console.error("Get hospital reports error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load hospital reports.",
    });
  }
};

export const confirmHospitalRequest = async (req, res) => {
  let connection;
  let inTransaction = false;

  try {
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid request ID.",
      });
    }

    const isAdmin = Boolean(req.user.is_admin);
    const orgIds = getVerifiedHospitalOrgIds(req.user);
    if (!isAdmin && orgIds.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Verified hospital organization membership required.",
      });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    inTransaction = true;

    const [rows] = await connection.execute(
      `SELECT id, request_code, patient_user_id, organization_id, facility_id,
              blood_group, units_needed, urgency, status, verification_status,
              area_name, latitude, longitude
       FROM blood_requests
       WHERE id = ?
       LIMIT 1`,
      [requestId]
    );

    if (!rows.length) {
      await connection.rollback();
      inTransaction = false;
      return res.status(404).json({
        success: false,
        message: "Blood request not found.",
      });
    }

    const request = rows[0];
    if (!isAdmin && !orgIds.includes(request.organization_id)) {
      await connection.rollback();
      inTransaction = false;
      return res.status(403).json({
        success: false,
        message: "You do not have organization access to confirm this request.",
      });
    }

    if (request.status !== "Active") {
      await connection.rollback();
      inTransaction = false;
      return res.status(409).json({
        success: false,
        message: `Only Active requests can be confirmed (current: ${request.status}).`,
      });
    }

    await connection.execute(
      `UPDATE blood_requests
       SET verification_status = 'verified',
           verified_by = ?,
           verified_at = NOW()
       WHERE id = ?`,
      [req.user.id, requestId]
    );

    const matchResult = await executeMatchingInTransaction(connection, request);

    await connection.commit();
    inTransaction = false;

    emitPendingSocketNotifications(
      req.app.locals.io || null,
      matchResult.pendingSocketEvents
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "hospital.request_confirmed",
      entityType: "blood_request",
      entityId: requestId,
      metadata: {
        request_code: request.request_code,
        matched_donors: matchResult.matchedDonors.length,
        notified_donors: matchResult.pendingSocketEvents.length,
      },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: `Request ${request.request_code} confirmed by hospital; ${matchResult.pendingSocketEvents.length} donor(s) notified.`,
      matching: {
        matched_count: matchResult.matchedDonors.length,
        notified_count: matchResult.pendingSocketEvents.length,
      },
    });
  } catch (error) {
    if (inTransaction && connection) {
      try {
        await connection.rollback();
      } catch (rollbackErr) {
        console.error("Rollback error:", rollbackErr.message);
      }
    }
    console.error("Confirm hospital request error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to confirm blood request.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};
