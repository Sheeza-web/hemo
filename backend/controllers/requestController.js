import crypto from "crypto";
import { pool } from "../config/db.js";
import { recordAuditLog } from "../utils/auditLog.js";
import {
  emitPendingSocketNotifications,
  executeMatchingInTransaction,
} from "../utils/matchingEngine.js";
import { COORDINATION_DISCLAIMER } from "../utils/bloodCompatibility.js";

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

function parseCoordinate(value, min, max) {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    return Number.NaN;
  }
  return num;
}

function generateRequestCode() {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `HEMO-${year}-${suffix}`;
}

async function expireStaleRequests() {
  await pool.execute(
    `UPDATE blood_requests
     SET status = 'Expired'
     WHERE status = 'Active' AND expires_at IS NOT NULL AND expires_at <= NOW()`
  );
}

const REQUEST_SELECT_SQL = `
  SELECT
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
    br.verified_by,
    br.verified_at,
    br.flagged_reason,
    br.area_name,
    br.latitude,
    br.longitude,
    br.notes,
    br.expires_at,
    br.created_at,
    br.updated_at
  FROM blood_requests br
  INNER JOIN users u ON u.id = br.patient_user_id
  LEFT JOIN organizations o ON o.id = br.organization_id
  LEFT JOIN facilities f ON f.id = br.facility_id
`;

export const listFacilities = async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT f.id, f.organization_id, o.name AS organization_name, f.name, f.facility_type, f.address, f.area_name, f.phone, f.latitude, f.longitude
       FROM facilities f
       INNER JOIN organizations o ON o.id = f.organization_id
       WHERE f.is_active = 1 AND o.status = 'verified'
       ORDER BY f.name ASC`
    );

    return res.status(200).json({
      success: true,
      facilities: rows,
    });
  } catch (error) {
    console.error("List facilities error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load facilities.",
    });
  }
};

export const listRequests = async (req, res) => {
  try {
    await expireStaleRequests();

    const { status, blood_group, urgency, scope } = req.query;
    const conditions = [];
    const params = [];

    if (scope === "mine") {
      conditions.push("br.patient_user_id = ?");
      params.push(req.user.id);
    } else if (!req.user.is_admin) {
      const orgIds = (req.user.organizations || [])
        .filter((o) => o.status === "verified")
        .map((o) => o.id);

      if (orgIds.length > 0) {
        conditions.push(
          `(br.patient_user_id = ? OR br.organization_id IN (${orgIds
            .map(() => "?")
            .join(",")}) OR br.status = 'Active')`
        );
        params.push(req.user.id, ...orgIds);
      } else {
        conditions.push("(br.patient_user_id = ? OR br.status = 'Active')");
        params.push(req.user.id);
      }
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
    const [rows] = await pool.execute(
      `${REQUEST_SELECT_SQL} ${whereClause} ORDER BY br.created_at DESC, br.id DESC LIMIT 100`,
      params
    );

    return res.status(200).json({
      success: true,
      requests: rows,
    });
  } catch (error) {
    console.error("List requests error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load blood requests.",
    });
  }
};

export const getRequestById = async (req, res) => {
  try {
    await expireStaleRequests();

    const identifier = req.params.id;
    const isNumeric = /^\d+$/.test(identifier);
    const [rows] = await pool.execute(
      `${REQUEST_SELECT_SQL} WHERE ${isNumeric ? "br.id = ?" : "br.request_code = ?"} LIMIT 1`,
      [isNumeric ? Number(identifier) : identifier]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Blood request not found.",
      });
    }

    const requestRow = rows[0];
    const isOwner = requestRow.patient_user_id === req.user.id;
    const isOrgMember = (req.user.organizations || []).some(
      (o) => o.status === "verified" && o.id === requestRow.organization_id
    );

    if (
      requestRow.status !== "Active" &&
      !isOwner &&
      !isOrgMember &&
      !req.user.is_admin
    ) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to this blood request.",
      });
    }

    return res.status(200).json({
      success: true,
      request: requestRow,
    });
  } catch (error) {
    console.error("Get request error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load blood request.",
    });
  }
};

export const createRequest = async (req, res) => {
  let connection;
  let inTransaction = false;

  try {
    const {
      blood_group,
      units_needed = 1,
      urgency,
      priority,
      facility_id,
      area_name,
      location_name,
      latitude,
      longitude,
      notes,
      expires_in_hours,
    } = req.body || {};

    if (!blood_group || !VALID_BLOOD_GROUPS.has(blood_group)) {
      return res.status(400).json({
        success: false,
        message: "A valid blood group is required.",
      });
    }

    const units = Number(units_needed);
    if (!Number.isInteger(units) || units < 1 || units > 10) {
      return res.status(400).json({
        success: false,
        message: "Units needed must be an integer between 1 and 10.",
      });
    }

    let resolvedUrgency = urgency || priority || "Urgent";
    if (resolvedUrgency === "Emergency") {
      resolvedUrgency = "Critical";
    }
    if (!VALID_URGENCIES.has(resolvedUrgency)) {
      return res.status(400).json({
        success: false,
        message: "Urgency must be Normal, Urgent, or Critical.",
      });
    }

    let resolvedOrgId = null;
    let resolvedFacilityId = null;
    let resolvedArea = (area_name || location_name || "").trim() || null;
    let resolvedLat = parseCoordinate(latitude, -90, 90);
    let resolvedLon = parseCoordinate(longitude, -180, 180);

    if (Number.isNaN(resolvedLat) || Number.isNaN(resolvedLon)) {
      return res.status(400).json({
        success: false,
        message: "Invalid latitude or longitude coordinates.",
      });
    }

    if (facility_id !== undefined && facility_id !== null && facility_id !== "") {
      const [facRows] = await pool.execute(
        `SELECT f.id, f.organization_id, f.name, f.area_name, f.latitude, f.longitude
         FROM facilities f
         INNER JOIN organizations o ON o.id = f.organization_id
         WHERE f.id = ? AND f.is_active = 1 AND o.status = 'verified'`,
        [Number(facility_id)]
      );

      if (!facRows.length) {
        return res.status(400).json({
          success: false,
          message: "Selected hospital or facility was not found or is not verified.",
        });
      }

      const fac = facRows[0];
      resolvedFacilityId = fac.id;
      resolvedOrgId = fac.organization_id;
      if (!resolvedArea) {
        resolvedArea = fac.area_name || fac.name;
      }
      if (resolvedLat === null && fac.latitude !== null) {
        resolvedLat = Number(fac.latitude);
      }
      if (resolvedLon === null && fac.longitude !== null) {
        resolvedLon = Number(fac.longitude);
      }
    }

    const defaultHours =
      resolvedUrgency === "Critical" ? 24 : resolvedUrgency === "Urgent" ? 48 : 72;
    const ttlHours =
      expires_in_hours !== undefined &&
      Number.isFinite(Number(expires_in_hours)) &&
      Number(expires_in_hours) > 0
        ? Math.min(Number(expires_in_hours), 336)
        : defaultHours;

    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
    const cleanedNotes = notes ? String(notes).trim() || null : null;

    const isPrivilegedRequester =
      Boolean(req.user.is_admin) ||
      (req.user.organizations || []).some((o) => o.status === "verified");

    connection = await pool.getConnection();
    await connection.beginTransaction();
    inTransaction = true;

    // H3 Abuse Control 1: Per-user open & daily request caps (non-privileged accounts)
    if (!isPrivilegedRequester) {
      const [[openRow]] = await connection.execute(
        "SELECT COUNT(*) AS cnt FROM blood_requests WHERE patient_user_id = ? AND status = 'Active'",
        [req.user.id]
      );
      if (Number(openRow.cnt) >= 3) {
        await connection.rollback();
        inTransaction = false;
        return res.status(429).json({
          success: false,
          code: "OPEN_REQUEST_LIMIT_REACHED",
          message:
            "You already have 3 active blood requests. Close or fulfill an existing request before creating another.",
        });
      }

      const [[dailyRow]] = await connection.execute(
        "SELECT COUNT(*) AS cnt FROM blood_requests WHERE patient_user_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)",
        [req.user.id]
      );
      if (Number(dailyRow.cnt) >= 5) {
        await connection.rollback();
        inTransaction = false;
        return res.status(429).json({
          success: false,
          code: "DAILY_REQUEST_LIMIT_REACHED",
          message:
            "Daily blood request limit (5 per 24 hours) reached. Please contact hospital staff for urgent assistance.",
        });
      }
    }

    // H3 Abuse Control 2: Duplicate detection (same requester + blood group + facility/area within 12h)
    const [dupRows] = await connection.execute(
      `SELECT id, request_code
       FROM blood_requests
       WHERE patient_user_id = ?
         AND blood_group = ?
         AND status = 'Active'
         AND created_at >= DATE_SUB(NOW(), INTERVAL 12 HOUR)
         AND (
           (? IS NOT NULL AND facility_id = ?)
           OR (? IS NULL AND facility_id IS NULL AND COALESCE(area_name, '') = COALESCE(?, ''))
         )
       LIMIT 1`,
      [
        req.user.id,
        blood_group,
        resolvedFacilityId,
        resolvedFacilityId,
        resolvedFacilityId,
        resolvedArea,
      ]
    );

    if (dupRows.length > 0) {
      await connection.rollback();
      inTransaction = false;
      return res.status(409).json({
        success: false,
        code: "DUPLICATE_REQUEST",
        message: `A similar active request (${dupRows[0].request_code}) for ${blood_group} already exists within the last 12 hours.`,
      });
    }

    // H3 Trust Policy: Emergency (Critical) from a verified requester or org/admin notifies immediately;
    // all other requests wait for hospital/admin confirmation.
    const notifyImmediately =
      isPrivilegedRequester ||
      (Boolean(req.user.is_verified) && resolvedUrgency === "Critical");
    const verificationStatus = notifyImmediately
      ? "verified"
      : "pending_hospital";
    const verifiedBy = notifyImmediately ? req.user.id : null;
    const verifiedAt = notifyImmediately ? new Date() : null;

    let insertedId = null;
    let requestCode = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      requestCode = generateRequestCode();
      try {
        const [result] = await connection.execute(
          `INSERT INTO blood_requests
           (request_code, patient_user_id, organization_id, facility_id, blood_group, units_needed, urgency, status, verification_status, verified_by, verified_at, area_name, latitude, longitude, notes, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            requestCode,
            req.user.id,
            resolvedOrgId,
            resolvedFacilityId,
            blood_group,
            units,
            resolvedUrgency,
            verificationStatus,
            verifiedBy,
            verifiedAt,
            resolvedArea,
            resolvedLat,
            resolvedLon,
            cleanedNotes,
            expiresAt,
          ]
        );
        insertedId = result.insertId;
        break;
      } catch (err) {
        if (err?.code !== "ER_DUP_ENTRY" || attempt === 4) {
          throw err;
        }
      }
    }

    const forceErrorForTest =
      process.env.NODE_ENV === "test" &&
      req.headers["x-test-force-match-error"] === "1";

    let matchResult = {
      matchedDonors: [],
      pendingSocketEvents: [],
    };

    if (notifyImmediately) {
      matchResult = await executeMatchingInTransaction(
        connection,
        {
          id: insertedId,
          request_code: requestCode,
          patient_user_id: req.user.id,
          organization_id: resolvedOrgId,
          facility_id: resolvedFacilityId,
          blood_group,
          units_needed: units,
          urgency: resolvedUrgency,
          status: "Active",
          area_name: resolvedArea,
          latitude: resolvedLat,
          longitude: resolvedLon,
        },
        { forceErrorForTest }
      );
    }

    await connection.commit();
    inTransaction = false;

    if (notifyImmediately) {
      emitPendingSocketNotifications(
        req.app.locals.io || null,
        matchResult.pendingSocketEvents
      );
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "request.created",
      entityType: "blood_request",
      entityId: insertedId,
      metadata: {
        request_code: requestCode,
        blood_group,
        units_needed: units,
        urgency: resolvedUrgency,
        verification_status: verificationStatus,
        matched_donors: matchResult.matchedDonors.length,
        notified_donors: matchResult.pendingSocketEvents.length,
      },
      ipAddress: req.ip,
    });

    const [createdRows] = await pool.execute(
      `${REQUEST_SELECT_SQL} WHERE br.id = ? LIMIT 1`,
      [insertedId]
    );

    return res.status(201).json({
      success: true,
      message: notifyImmediately
        ? `Blood request ${requestCode} created and verified.`
        : `Blood request ${requestCode} created and awaiting hospital/admin confirmation.`,
      request: createdRows[0],
      matching: {
        awaiting_verification: !notifyImmediately,
        matched_count: matchResult.matchedDonors.length,
        notified_count: matchResult.pendingSocketEvents.length,
        donors: matchResult.matchedDonors,
        disclaimer: COORDINATION_DISCLAIMER,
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
    console.error("Create request error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create blood request.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

export const updateRequestStatus = async (req, res) => {
  try {
    const requestId = Number(req.params.id);
    const { status } = req.body || {};

    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid request ID.",
      });
    }

    if (!status || !VALID_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        message:
          "Status must be one of Active, Fulfilled, Cancelled, Closed, or Expired.",
      });
    }

    const [rows] = await pool.execute(
      "SELECT id, request_code, patient_user_id, organization_id, status FROM blood_requests WHERE id = ? LIMIT 1",
      [requestId]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Blood request not found.",
      });
    }

    const target = rows[0];
    const isOwner = target.patient_user_id === req.user.id;
    const isOrgMember = (req.user.organizations || []).some(
      (o) => o.status === "verified" && o.id === target.organization_id
    );

    if (!isOwner && !isOrgMember && !req.user.is_admin) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to update this blood request.",
      });
    }

    await pool.execute("UPDATE blood_requests SET status = ? WHERE id = ?", [
      status,
      requestId,
    ]);

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "request.status_updated",
      entityType: "blood_request",
      entityId: requestId,
      metadata: {
        request_code: target.request_code,
        previous_status: target.status,
        next_status: status,
      },
      ipAddress: req.ip,
    });

    const [updatedRows] = await pool.execute(
      `${REQUEST_SELECT_SQL} WHERE br.id = ? LIMIT 1`,
      [requestId]
    );

    return res.status(200).json({
      success: true,
      message: `Request ${target.request_code} marked as ${status}.`,
      request: updatedRows[0],
    });
  } catch (error) {
    console.error("Update request status error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update blood request status.",
    });
  }
};
