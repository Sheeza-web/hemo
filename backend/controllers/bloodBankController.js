import { pool } from "../config/db.js";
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

function getVerifiedBloodBankOrgIds(user) {
  return (user.organizations || [])
    .filter((o) => o.type === "blood_bank" && o.status === "verified")
    .map((o) => o.id);
}

function computeAlertBadge(unitsAvailable, expiresAt) {
  if (expiresAt) {
    const daysLeft = Math.ceil(
      (new Date(expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    );
    if (daysLeft <= 0) return "Expired";
    if (daysLeft <= 5) return `Expires in ${daysLeft}d`;
  }
  if (Number(unitsAvailable) < 3) return "Low Stock";
  return "Healthy";
}

export const getInventory = async (req, res) => {
  try {
    const isAdmin = Boolean(req.user.is_admin);
    const orgIds = getVerifiedBloodBankOrgIds(req.user);

    if (!isAdmin && orgIds.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Verified blood bank organization membership required.",
      });
    }

    const { facility_id } = req.query;
    const facConditions = ["f.is_active = 1", "f.facility_type = 'blood_bank'"];
    const facParams = [];

    if (!isAdmin) {
      facConditions.push(
        `f.organization_id IN (${orgIds.map(() => "?").join(",")})`
      );
      facParams.push(...orgIds);
    }

    const [facilities] = await pool.execute(
      `SELECT f.id, f.organization_id, o.name AS organization_name, f.name, f.area_name, f.phone
       FROM facilities f
       INNER JOIN organizations o ON o.id = f.organization_id
       WHERE ${facConditions.join(" AND ")}
       ORDER BY f.name ASC`,
      facParams
    );

    const invConditions = [];
    const invParams = [];

    if (!isAdmin) {
      invConditions.push(
        `f.organization_id IN (${orgIds.map(() => "?").join(",")})`
      );
      invParams.push(...orgIds);
    }
    if (facility_id && /^\d+$/.test(String(facility_id))) {
      invConditions.push("bi.facility_id = ?");
      invParams.push(Number(facility_id));
    }

    const whereClause = invConditions.length
      ? `WHERE ${invConditions.join(" AND ")}`
      : "";

    const [invRows] = await pool.execute(
      `SELECT
         bi.id,
         bi.facility_id,
         f.organization_id,
         f.name AS facility_name,
         bi.blood_group,
         bi.units_available,
         bi.expires_at,
         bi.updated_at
       FROM blood_inventory bi
       INNER JOIN facilities f ON f.id = bi.facility_id
       ${whereClause}
       ORDER BY f.name ASC, bi.blood_group ASC`,
      invParams
    );

    const inventory = invRows.map((row) => ({
      ...row,
      units_available: Number(row.units_available),
      alert_badge: computeAlertBadge(row.units_available, row.expires_at),
    }));

    const [historyRows] = await pool.execute(
      `SELECT
         ih.id,
         ih.facility_id,
         f.name AS facility_name,
         ih.blood_group,
         ih.delta_units,
         ih.units_after,
         ih.reason,
         u.name AS changed_by_name,
         ih.created_at
       FROM inventory_history ih
       INNER JOIN facilities f ON f.id = ih.facility_id
       LEFT JOIN users u ON u.id = ih.changed_by
       ${whereClause.replace(/bi\./g, "ih.")}
       ORDER BY ih.created_at DESC, ih.id DESC
       LIMIT 25`,
      invParams
    );

    const nowMs = Date.now();
    const fiveDaysMs = 5 * 24 * 60 * 60 * 1000;
    const stats = {
      total_units: inventory.reduce((s, r) => s + r.units_available, 0),
      low_stock_groups: inventory.filter((r) => r.units_available < 3).length,
      near_expiry_units: inventory
        .filter(
          (r) =>
            r.expires_at &&
            new Date(r.expires_at).getTime() - nowMs <= fiveDaysMs
        )
        .reduce((s, r) => s + r.units_available, 0),
    };

    return res.status(200).json({
      success: true,
      facilities,
      inventory,
      history: historyRows,
      stats,
    });
  } catch (error) {
    console.error("Get inventory error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load blood bank inventory.",
    });
  }
};

export const updateInventory = async (req, res) => {
  let connection;
  let inTransaction = false;

  try {
    const isAdmin = Boolean(req.user.is_admin);
    const orgIds = getVerifiedBloodBankOrgIds(req.user);

    if (!isAdmin && orgIds.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Verified blood bank organization membership required.",
      });
    }

    const {
      facility_id,
      blood_group,
      operation = "delta",
      units,
      units_available,
      expires_at,
      reason,
    } = req.body || {};

    const targetFacilityId = Number(facility_id);
    if (!Number.isInteger(targetFacilityId) || targetFacilityId <= 0) {
      return res.status(400).json({
        success: false,
        message: "A valid facility_id is required.",
      });
    }

    if (!blood_group || !VALID_BLOOD_GROUPS.has(blood_group)) {
      return res.status(400).json({
        success: false,
        message: "A valid blood_group is required.",
      });
    }

    if (operation !== "delta" && operation !== "set") {
      return res.status(400).json({
        success: false,
        message: "Operation must be 'delta' or 'set'.",
      });
    }

    const numericUnits = Number(
      operation === "set" ? (units_available ?? units) : (units ?? units_available)
    );
    if (!Number.isInteger(numericUnits)) {
      return res.status(400).json({
        success: false,
        message: "Units must be an integer.",
      });
    }

    const [facRows] = await pool.execute(
      `SELECT f.id, f.organization_id, f.facility_type, o.status AS org_status
       FROM facilities f
       INNER JOIN organizations o ON o.id = f.organization_id
       WHERE f.id = ? AND f.is_active = 1
       LIMIT 1`,
      [targetFacilityId]
    );

    if (!facRows.length) {
      return res.status(404).json({
        success: false,
        message: "Blood bank facility not found.",
      });
    }

    const facility = facRows[0];
    if (!isAdmin && !orgIds.includes(facility.organization_id)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to modify inventory for this facility.",
      });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    inTransaction = true;

    const [existingRows] = await connection.execute(
      `SELECT id, units_available, expires_at
       FROM blood_inventory
       WHERE facility_id = ? AND blood_group = ?
       FOR UPDATE`,
      [targetFacilityId, blood_group]
    );

    let inventoryId;
    let previousUnits = 0;
    let nextUnits;
    let resolvedExpiry = expires_at || null;

    if (existingRows.length > 0) {
      const current = existingRows[0];
      inventoryId = current.id;
      previousUnits = Number(current.units_available);
      nextUnits =
        operation === "set" ? numericUnits : previousUnits + numericUnits;
      if (!resolvedExpiry) {
        resolvedExpiry = current.expires_at;
      }
    } else {
      nextUnits = numericUnits;
    }

    if (nextUnits < 0) {
      await connection.rollback();
      inTransaction = false;
      return res.status(409).json({
        success: false,
        code: "INSUFFICIENT_STOCK",
        message: `Inventory cannot go below 0 (current: ${previousUnits}).`,
      });
    }

    const deltaUnits = nextUnits - previousUnits;

    if (existingRows.length > 0) {
      await connection.execute(
        `UPDATE blood_inventory
         SET units_available = ?, expires_at = ?, updated_by = ?
         WHERE id = ?`,
        [nextUnits, resolvedExpiry, req.user.id, inventoryId]
      );
    } else {
      const [insRes] = await connection.execute(
        `INSERT INTO blood_inventory (facility_id, blood_group, units_available, expires_at, updated_by)
         VALUES (?, ?, ?, ?, ?)`,
        [targetFacilityId, blood_group, nextUnits, resolvedExpiry, req.user.id]
      );
      inventoryId = insRes.insertId;
    }

    const cleanedReason =
      (reason ? String(reason).trim() : "") ||
      (deltaUnits >= 0 ? "Stock added" : "Stock issued / deducted");

    await connection.execute(
      `INSERT INTO inventory_history
       (inventory_id, facility_id, blood_group, delta_units, units_after, reason, changed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        inventoryId,
        targetFacilityId,
        blood_group,
        deltaUnits,
        nextUnits,
        cleanedReason,
        req.user.id,
      ]
    );

    await connection.commit();
    inTransaction = false;

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "inventory.updated",
      entityType: "blood_inventory",
      entityId: inventoryId,
      metadata: {
        facility_id: targetFacilityId,
        blood_group,
        delta_units: deltaUnits,
        units_after: nextUnits,
        reason: cleanedReason,
      },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: `${blood_group} inventory updated to ${nextUnits} unit(s).`,
      item: {
        id: inventoryId,
        facility_id: targetFacilityId,
        blood_group,
        units_available: nextUnits,
        expires_at: resolvedExpiry,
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
    console.error("Update inventory error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update inventory.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};
