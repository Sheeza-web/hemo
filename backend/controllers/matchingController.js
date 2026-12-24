import { pool } from "../config/db.js";
import {
  COMPATIBLE_DONOR_GROUPS,
  COORDINATION_DISCLAIMER,
  getCompatibleDonorGroups,
} from "../utils/bloodCompatibility.js";
import {
  anonymizeName,
  getMatchingPolicy,
  toDistanceBand,
} from "../utils/matchingPolicy.js";
import {
  emitPendingSocketNotifications,
  executeMatchingInTransaction,
} from "../utils/matchingEngine.js";
import { recordAuditLog } from "../utils/auditLog.js";

function canAccessRequestMatching(user, request) {
  const isOwner = request.patient_user_id === user.id;
  const isOrgMember = (user.organizations || []).some(
    (o) => o.status === "verified" && o.id === request.organization_id
  );
  return isOwner || isOrgMember || Boolean(user.is_admin);
}

export const getCompatibilityTable = async (req, res) => {
  const policy = await getMatchingPolicy();
  return res.status(200).json({
    success: true,
    compatibility: COMPATIBLE_DONOR_GROUPS,
    policy,
    disclaimer: COORDINATION_DISCLAIMER,
  });
};

/**
 * Strictly READ-ONLY view of matched donors for a blood request.
 * Donor phone is hidden until response === 'Accepted' (H1 privacy rule).
 */
export const getMatchedDonorsForRequest = async (req, res) => {
  try {
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid request ID.",
      });
    }

    const [reqRows] = await pool.execute(
      `SELECT id, request_code, patient_user_id, organization_id, facility_id,
              blood_group, units_needed, urgency, status, area_name, latitude, longitude
       FROM blood_requests
       WHERE id = ?
       LIMIT 1`,
      [requestId]
    );

    if (!reqRows.length) {
      return res.status(404).json({
        success: false,
        message: "Blood request not found.",
      });
    }

    const request = reqRows[0];
    if (!canAccessRequestMatching(req.user, request)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view donor matches for this request.",
      });
    }

    const [matchRows] = await pool.execute(
      `SELECT
         dr.id AS donor_request_id,
         dr.donor_profile_id,
         dr.distance_km,
         dr.response,
         dr.donation_status,
         dp.blood_group,
         dp.is_verified,
         dp.area_name,
         u.name,
         u.phone
       FROM donor_requests dr
       INNER JOIN donor_profiles dp ON dp.id = dr.donor_profile_id
       INNER JOIN users u ON u.id = dp.user_id
       WHERE dr.request_id = ?
       ORDER BY
         FIELD(dr.response, 'Accepted', 'Pending', 'Declined', 'Expired'),
         CASE WHEN dr.distance_km IS NULL THEN 1 ELSE 0 END,
         dr.distance_km ASC,
         CASE WHEN dp.blood_group = ? THEN 0 ELSE 1 END`,
      [requestId, request.blood_group]
    );

    const requestHasCoords =
      request.latitude !== null && request.longitude !== null;

    const donors = matchRows.map((row) => {
      const hasAccepted = row.response === "Accepted";
      const distanceKm =
        row.distance_km !== null ? Number(row.distance_km) : null;
      return {
        donor_request_id: row.donor_request_id,
        donor_profile_id: row.donor_profile_id,
        display_name: hasAccepted ? row.name : anonymizeName(row.name),
        phone: hasAccepted ? row.phone : null,
        contact_hidden: !hasAccepted,
        blood_group: row.blood_group,
        exact_match: row.blood_group === request.blood_group,
        is_verified: Boolean(row.is_verified),
        area_name: row.area_name,
        distance_km: distanceKm,
        distance_band: toDistanceBand(distanceKm),
        location_status: distanceKm !== null ? "ok" : "location_unavailable",
        response: row.response,
        donation_status: row.donation_status,
      };
    });

    return res.status(200).json({
      success: true,
      disclaimer: COORDINATION_DISCLAIMER,
      location_available: requestHasCoords,
      compatible_groups: getCompatibleDonorGroups(request.blood_group),
      request: {
        id: request.id,
        request_code: request.request_code,
        blood_group: request.blood_group,
        urgency: request.urgency,
        status: request.status,
      },
      donors,
    });
  } catch (error) {
    console.error("Get matched donors error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load matched donors.",
    });
  }
};

/**
 * Explicit POST action to re-run matching (idempotent; never duplicates notifications).
 */
export const rerunMatchingForRequest = async (req, res) => {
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

    connection = await pool.getConnection();
    await connection.beginTransaction();
    inTransaction = true;

    const [reqRows] = await connection.execute(
      `SELECT id, request_code, patient_user_id, organization_id, facility_id,
              blood_group, units_needed, urgency, status, verification_status, area_name, latitude, longitude
       FROM blood_requests
       WHERE id = ?
       LIMIT 1`,
      [requestId]
    );

    if (!reqRows.length) {
      await connection.rollback();
      inTransaction = false;
      return res.status(404).json({
        success: false,
        message: "Blood request not found.",
      });
    }

    const request = reqRows[0];
    if (!canAccessRequestMatching(req.user, request)) {
      await connection.rollback();
      inTransaction = false;
      return res.status(403).json({
        success: false,
        message: "You are not authorized to run donor matching for this request.",
      });
    }

    if (request.verification_status !== "verified") {
      await connection.rollback();
      inTransaction = false;
      return res.status(409).json({
        success: false,
        code: "REQUEST_NOT_VERIFIED",
        message:
          "This request must be confirmed by a hospital or administrator before notifying donors.",
      });
    }

    const result = await executeMatchingInTransaction(connection, request);

    await connection.commit();
    inTransaction = false;

    emitPendingSocketNotifications(
      req.app.locals.io || null,
      result.pendingSocketEvents
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "matching.executed",
      entityType: "blood_request",
      entityId: request.id,
      metadata: {
        request_code: request.request_code,
        matched_count: result.matchedDonors.length,
        newly_notified: result.pendingSocketEvents.length,
      },
      ipAddress: req.ip,
    });

    return getMatchedDonorsForRequest(req, res);
  } catch (error) {
    if (inTransaction && connection) {
      try {
        await connection.rollback();
      } catch (rollbackErr) {
        console.error("Rollback error:", rollbackErr.message);
      }
    }
    console.error("Re-run matching error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to run donor matching.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};
