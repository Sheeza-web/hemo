import bcrypt from "bcrypt";
import { pool } from "../config/db.js";
import { recordAuditLog } from "../utils/auditLog.js";
import {
  emitPendingSocketNotifications,
  executeMatchingInTransaction,
} from "../utils/matchingEngine.js";
import {
  generateTemporaryPassword,
  validatePasswordStrength,
} from "../utils/passwordPolicy.js";

const VALID_ORG_TYPES = new Set(["hospital", "blood_bank", "ngo"]);
const VALID_ORG_STATUSES = new Set(["pending", "verified", "suspended"]);
const BCRYPT_ROUNDS = 12;

export const getAdminOverview = async (req, res) => {
  try {
    const [[userTotals]] = await pool.execute(
      `SELECT
         COUNT(*) AS total_users,
         SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) AS suspended_users
       FROM users`
    );
    const [[donorTotals]] = await pool.execute(
      `SELECT
         COUNT(*) AS total_donors,
         SUM(CASE WHEN is_verified = 0 THEN 1 ELSE 0 END) AS unverified_donors
       FROM donor_profiles`
    );
    const [[reqTotals]] = await pool.execute(
      `SELECT
         COUNT(*) AS total_requests,
         SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END) AS active_requests,
         SUM(CASE WHEN status = 'Fulfilled' THEN 1 ELSE 0 END) AS fulfilled_requests
       FROM blood_requests`
    );
    const [[invTotals]] = await pool.execute(
      "SELECT COALESCE(SUM(units_available), 0) AS inventory_units_in_stock FROM blood_inventory"
    );
    const [[orgTotals]] = await pool.execute(
      `SELECT
         COUNT(*) AS total_organizations,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_organizations
       FROM organizations`
    );

    const [auditLogs] = await pool.execute(
      `SELECT
         al.id,
         al.actor_user_id,
         u.name AS actor_name,
         al.action,
         al.entity_type,
         al.entity_id,
         al.metadata_json,
         al.created_at
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_user_id
       ORDER BY al.created_at DESC, al.id DESC
       LIMIT 30`
    );

    return res.status(200).json({
      success: true,
      metrics: {
        total_users: Number(userTotals.total_users || 0),
        suspended_users: Number(userTotals.suspended_users || 0),
        total_donors: Number(donorTotals.total_donors || 0),
        unverified_donors: Number(donorTotals.unverified_donors || 0),
        total_requests: Number(reqTotals.total_requests || 0),
        active_requests: Number(reqTotals.active_requests || 0),
        fulfilled_requests: Number(reqTotals.fulfilled_requests || 0),
        inventory_units_in_stock: Number(invTotals.inventory_units_in_stock || 0),
        total_organizations: Number(orgTotals.total_organizations || 0),
        pending_organizations: Number(orgTotals.pending_organizations || 0),
      },
      audit_logs: auditLogs,
    });
  } catch (error) {
    console.error("Admin overview error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load admin overview.",
    });
  }
};

export const listAdminUsers = async (req, res) => {
  try {
    const { role, search } = req.query;
    const [rows] = await pool.execute(
      `SELECT
         u.id,
         u.name,
         u.email,
         u.phone,
         u.is_active,
         u.is_admin,
         u.active_mode,
         u.created_at,
         dp.id AS donor_profile_id,
         dp.blood_group,
         dp.is_verified AS donor_verified,
         GROUP_CONCAT(DISTINCT o.type) AS org_types
       FROM users u
       LEFT JOIN donor_profiles dp ON dp.user_id = u.id
       LEFT JOIN organization_members om ON om.user_id = u.id AND om.is_active = 1
       LEFT JOIN organizations o ON o.id = om.organization_id
       GROUP BY u.id
       ORDER BY u.id ASC`
    );

    let users = rows.map((u) => {
      const orgTypes = u.org_types ? u.org_types.split(",") : [];
      let derivedRole = u.active_mode || "patient";
      if (u.is_admin) derivedRole = "admin";
      else if (orgTypes.includes("hospital")) derivedRole = "hospital";
      else if (orgTypes.includes("blood_bank")) derivedRole = "blood_bank";
      else if (orgTypes.includes("ngo")) derivedRole = "authorized_organization";
      else if (u.donor_profile_id && u.active_mode === "donor") derivedRole = "donor";

      return {
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        is_active: Boolean(u.is_active),
        is_admin: Boolean(u.is_admin),
        status: u.is_active ? "active" : "suspended",
        role: derivedRole,
        has_donor_profile: Boolean(u.donor_profile_id),
        blood_group: u.blood_group || null,
        donor_verified: Boolean(u.donor_verified),
        created_at: u.created_at,
      };
    });

    if (role && role !== "all") {
      users = users.filter((u) => u.role === role);
    }

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      users = users.filter(
        (u) =>
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.phone && u.phone.toLowerCase().includes(q))
      );
    }

    return res.status(200).json({
      success: true,
      users,
    });
  } catch (error) {
    console.error("List admin users error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load users.",
    });
  }
};

export const updateUserStatus = async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    const { action } = req.body || {};

    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID.",
      });
    }

    if (action !== "suspend" && action !== "activate") {
      return res.status(400).json({
        success: false,
        message: "Action must be 'suspend' or 'activate'.",
      });
    }

    const [rows] = await pool.execute(
      "SELECT id, is_admin, is_active FROM users WHERE id = ? LIMIT 1",
      [targetId]
    );
    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    if (rows[0].is_admin) {
      return res.status(403).json({
        success: false,
        message: "Administrator accounts cannot be suspended via this endpoint.",
      });
    }

    const nextActive = action === "activate" ? 1 : 0;
    await pool.execute("UPDATE users SET is_active = ? WHERE id = ?", [
      nextActive,
      targetId,
    ]);

    await recordAuditLog({
      actorUserId: req.user.id,
      action: action === "activate" ? "admin.user_activated" : "admin.user_suspended",
      entityType: "user",
      entityId: targetId,
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: `User #${targetId} ${action === "activate" ? "reactivated" : "suspended"}.`,
    });
  } catch (error) {
    console.error("Update user status error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update user status.",
    });
  }
};

export const listOrganizations = async (req, res) => {
  try {
    const [orgs] = await pool.execute(
      `SELECT
         o.id,
         o.name,
         o.type,
         o.registration_number,
         o.status,
         o.verified_at,
         o.created_at,
         (SELECT COUNT(*) FROM facilities f WHERE f.organization_id = o.id AND f.is_active = 1) AS facilities_count,
         (SELECT COUNT(*) FROM organization_members om WHERE om.organization_id = o.id AND om.is_active = 1) AS members_count
       FROM organizations o
       ORDER BY o.created_at DESC, o.id DESC`
    );

    const [facilities] = await pool.execute(
      `SELECT id, organization_id, name, facility_type, address, area_name, phone, is_active
       FROM facilities
       ORDER BY organization_id ASC, name ASC`
    );

    return res.status(200).json({
      success: true,
      organizations: orgs,
      facilities,
    });
  } catch (error) {
    console.error("List organizations error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load organizations.",
    });
  }
};

export const createOrganization = async (req, res) => {
  let connection;
  let inTransaction = false;

  try {
    const {
      name,
      type,
      registration_number,
      status = "verified",
      facility_name,
      facility_area,
      facility_address,
      facility_phone,
      staff_name,
      staff_email,
      staff_password,
    } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({
        success: false,
        message: "Organization name is required.",
      });
    }

    if (!type || !VALID_ORG_TYPES.has(type)) {
      return res.status(400).json({
        success: false,
        message: "Organization type must be hospital, blood_bank, or ngo.",
      });
    }

    if (!VALID_ORG_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be pending, verified, or suspended.",
      });
    }

    if (staff_email) {
      const pwCheck = validatePasswordStrength(staff_password);
      if (!pwCheck.valid) {
        return res.status(400).json({
          success: false,
          message: `Initial staff password invalid: ${pwCheck.message}`,
        });
      }
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    inTransaction = true;

    const [orgRes] = await connection.execute(
      `INSERT INTO organizations (name, type, registration_number, status, verified_by, verified_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        String(name).trim(),
        type,
        registration_number ? String(registration_number).trim() : null,
        status,
        status === "verified" ? req.user.id : null,
        status === "verified" ? new Date() : null,
        req.user.id,
      ]
    );
    const orgId = orgRes.insertId;

    let facilityId = null;
    if (facility_name && String(facility_name).trim()) {
      const facilityType =
        type === "ngo" ? "campaign_site" : type;
      const [facRes] = await connection.execute(
        `INSERT INTO facilities (organization_id, name, facility_type, address, area_name, phone, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [
          orgId,
          String(facility_name).trim(),
          facilityType,
          facility_address ? String(facility_address).trim() : null,
          facility_area ? String(facility_area).trim() : null,
          facility_phone ? String(facility_phone).trim() : null,
        ]
      );
      facilityId = facRes.insertId;
    }

    let staffUserId = null;
    if (staff_email && String(staff_email).trim()) {
      const normalizedEmail = String(staff_email).trim().toLowerCase();
      const [existing] = await connection.execute(
        "SELECT id FROM users WHERE email = ? LIMIT 1",
        [normalizedEmail]
      );
      if (existing.length > 0) {
        staffUserId = existing[0].id;
      } else {
        const hash = await bcrypt.hash(String(staff_password), BCRYPT_ROUNDS);
        const [uRes] = await connection.execute(
          `INSERT INTO users (name, email, phone, password_hash, must_change_password, is_active, is_admin, active_mode, preferred_language)
           VALUES (?, ?, ?, ?, 1, 1, 0, 'patient', 'en')`,
          [
            (staff_name || `${name} Staff`).trim(),
            normalizedEmail,
            facility_phone ? String(facility_phone).trim() : null,
            hash,
          ]
        );
        staffUserId = uRes.insertId;
      }

      await connection.execute(
        `INSERT INTO organization_members (organization_id, user_id, member_role, is_active)
         VALUES (?, ?, 'owner', 1)
         ON DUPLICATE KEY UPDATE is_active = 1`,
        [orgId, staffUserId]
      );
    }

    await connection.commit();
    inTransaction = false;

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "admin.organization_created",
      entityType: "organization",
      entityId: orgId,
      metadata: { name, type, status, facilityId, staffUserId },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      success: true,
      message: `Organization '${String(name).trim()}' created.`,
      organization: {
        id: orgId,
        name: String(name).trim(),
        type,
        status,
        facility_id: facilityId,
        staff_user_id: staffUserId,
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
    console.error("Create organization error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create organization.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

export const updateOrganizationStatus = async (req, res) => {
  try {
    const orgId = Number(req.params.id);
    const { status } = req.body || {};

    if (!Number.isInteger(orgId) || orgId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid organization ID.",
      });
    }

    if (!status || !VALID_ORG_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be pending, verified, or suspended.",
      });
    }

    const [rows] = await pool.execute(
      "SELECT id, name, status FROM organizations WHERE id = ? LIMIT 1",
      [orgId]
    );
    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Organization not found.",
      });
    }

    await pool.execute(
      `UPDATE organizations
       SET status = ?,
           verified_by = CASE WHEN ? = 'verified' THEN ? ELSE verified_by END,
           verified_at = CASE WHEN ? = 'verified' THEN NOW() ELSE verified_at END
       WHERE id = ?`,
      [status, status, req.user.id, status, orgId]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "admin.organization_status_updated",
      entityType: "organization",
      entityId: orgId,
      metadata: {
        name: rows[0].name,
        previous_status: rows[0].status,
        next_status: status,
      },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: `Organization '${rows[0].name}' updated to ${status}.`,
    });
  } catch (error) {
    console.error("Update org status error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update organization status.",
    });
  }
};

export const addOrganizationFacility = async (req, res) => {
  try {
    const orgId = Number(req.params.id);
    const { name, address, area_name, phone } = req.body || {};

    if (!Number.isInteger(orgId) || orgId <= 0 || !name || !String(name).trim()) {
      return res.status(400).json({
        success: false,
        message: "Valid organization ID and facility name are required.",
      });
    }

    const [orgRows] = await pool.execute(
      "SELECT id, type FROM organizations WHERE id = ? LIMIT 1",
      [orgId]
    );
    if (!orgRows.length) {
      return res.status(404).json({
        success: false,
        message: "Organization not found.",
      });
    }

    const facType =
      orgRows[0].type === "ngo" ? "campaign_site" : orgRows[0].type;

    const [ins] = await pool.execute(
      `INSERT INTO facilities (organization_id, name, facility_type, address, area_name, phone, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [
        orgId,
        String(name).trim(),
        facType,
        address ? String(address).trim() : null,
        area_name ? String(area_name).trim() : null,
        phone ? String(phone).trim() : null,
      ]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "admin.facility_added",
      entityType: "facility",
      entityId: ins.insertId,
      metadata: { organization_id: orgId, name: String(name).trim() },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      success: true,
      message: `Facility '${String(name).trim()}' added.`,
      facility_id: ins.insertId,
    });
  } catch (error) {
    console.error("Add facility error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to add facility.",
    });
  }
};

export const verifyDonorProfile = async (req, res) => {
  try {
    const donorProfileId = Number(req.params.donorProfileId);
    const { is_verified } = req.body || {};

    if (!Number.isInteger(donorProfileId) || donorProfileId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid donor profile ID.",
      });
    }

    const verifiedVal = is_verified === false || is_verified === 0 ? 0 : 1;

    const [result] = await pool.execute(
      `UPDATE donor_profiles
       SET is_verified = ?,
           verified_by = ?,
           verified_at = CASE WHEN ? = 1 THEN NOW() ELSE NULL END
       WHERE id = ?`,
      [verifiedVal, req.user.id, verifiedVal, donorProfileId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Donor profile not found.",
      });
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: verifiedVal ? "admin.donor_verified" : "admin.donor_unverified",
      entityType: "donor_profile",
      entityId: donorProfileId,
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: verifiedVal ? "Donor verified." : "Donor verification revoked.",
    });
  } catch (error) {
    console.error("Verify donor error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update donor verification.",
    });
  }
};

export const listAdminDonors = async (req, res) => {
  try {
    const [donors] = await pool.execute(
      `SELECT
         dp.id AS donor_profile_id,
         dp.user_id,
         u.name,
         u.email,
         u.phone,
         dp.blood_group,
         dp.is_available,
         dp.is_verified,
         dp.area_name,
         dp.verified_at
       FROM donor_profiles dp
       INNER JOIN users u ON u.id = dp.user_id
       ORDER BY dp.is_verified ASC, dp.id DESC`
    );

    return res.status(200).json({
      success: true,
      donors,
    });
  } catch (error) {
    console.error("List admin donors error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load donors.",
    });
  }
};

export const getMatchingSettings = async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT require_verified_donors, cooldown_days, max_radius_km,
              wave_size_critical, wave_size_urgent, wave_size_normal, updated_at
       FROM matching_settings WHERE id = 1 LIMIT 1`
    );
    return res.status(200).json({
      success: true,
      settings: rows[0] || null,
    });
  } catch (error) {
    console.error("Get matching settings error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load matching settings.",
    });
  }
};

export const updateMatchingSettings = async (req, res) => {
  try {
    const {
      require_verified_donors,
      cooldown_days,
      max_radius_km,
      wave_size_critical,
      wave_size_urgent,
      wave_size_normal,
    } = req.body || {};

    const [currentRows] = await pool.execute(
      "SELECT * FROM matching_settings WHERE id = 1 LIMIT 1"
    );
    const curr = currentRows[0] || {
      require_verified_donors: 1,
      cooldown_days: 90,
      max_radius_km: 50,
      wave_size_critical: 25,
      wave_size_urgent: 15,
      wave_size_normal: 10,
    };

    const nextReqVer =
      require_verified_donors === undefined
        ? curr.require_verified_donors
        : require_verified_donors
        ? 1
        : 0;
    const nextCooldown =
      cooldown_days !== undefined ? Number(cooldown_days) : Number(curr.cooldown_days);
    const nextRadius =
      max_radius_km !== undefined ? Number(max_radius_km) : Number(curr.max_radius_km);
    const nextCrit =
      wave_size_critical !== undefined
        ? Number(wave_size_critical)
        : Number(curr.wave_size_critical);
    const nextUrg =
      wave_size_urgent !== undefined
        ? Number(wave_size_urgent)
        : Number(curr.wave_size_urgent);
    const nextNorm =
      wave_size_normal !== undefined
        ? Number(wave_size_normal)
        : Number(curr.wave_size_normal);

    if (
      !Number.isInteger(nextCooldown) ||
      nextCooldown < 0 ||
      !Number.isFinite(nextRadius) ||
      nextRadius <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid cooldown_days or max_radius_km.",
      });
    }

    await pool.execute(
      `UPDATE matching_settings
       SET require_verified_donors = ?, cooldown_days = ?, max_radius_km = ?,
           wave_size_critical = ?, wave_size_urgent = ?, wave_size_normal = ?, updated_by = ?
       WHERE id = 1`,
      [nextReqVer, nextCooldown, nextRadius, nextCrit, nextUrg, nextNorm, req.user.id]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "admin.matching_settings_updated",
      entityType: "matching_settings",
      entityId: 1,
      metadata: {
        require_verified_donors: Boolean(nextReqVer),
        cooldown_days: nextCooldown,
        max_radius_km: nextRadius,
      },
      ipAddress: req.ip,
    });

    const [updated] = await pool.execute(
      "SELECT * FROM matching_settings WHERE id = 1 LIMIT 1"
    );
    return res.status(200).json({
      success: true,
      message: "Matching settings updated.",
      settings: updated[0],
    });
  } catch (error) {
    console.error("Update matching settings error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update matching settings.",
    });
  }
};

export const listAdminRequests = async (req, res) => {
  try {
    const [requests] = await pool.execute(
      `SELECT
         br.id,
         br.request_code,
         br.patient_user_id,
         u.name AS patient_name,
         u.email AS patient_email,
         br.blood_group,
         br.units_needed,
         br.urgency,
         br.status,
         br.verification_status,
         br.flagged_reason,
         COALESCE(f.name, br.area_name) AS location_label,
         br.created_at
       FROM blood_requests br
       INNER JOIN users u ON u.id = br.patient_user_id
       LEFT JOIN facilities f ON f.id = br.facility_id
       ORDER BY FIELD(br.verification_status, 'pending_hospital', 'flagged', 'verified'), br.created_at DESC
       LIMIT 100`
    );

    return res.status(200).json({
      success: true,
      requests,
    });
  } catch (error) {
    console.error("List admin requests error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load blood requests.",
    });
  }
};

export const moderateRequest = async (req, res) => {
  let connection;
  let inTransaction = false;

  try {
    const requestId = Number(req.params.id);
    const { action, reason, suspend_user = false } = req.body || {};

    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid request ID." });
    }

    if (!["confirm", "flag", "close"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Action must be 'confirm', 'flag', or 'close'.",
      });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    inTransaction = true;

    const [rows] = await connection.execute(
      `SELECT id, request_code, patient_user_id, organization_id, facility_id,
              blood_group, units_needed, urgency, status, verification_status,
              area_name, latitude, longitude
       FROM blood_requests WHERE id = ? LIMIT 1`,
      [requestId]
    );

    if (!rows.length) {
      await connection.rollback();
      inTransaction = false;
      return res.status(404).json({ success: false, message: "Blood request not found." });
    }

    const target = rows[0];
    let pendingSocketEvents = [];

    if (action === "confirm") {
      await connection.execute(
        `UPDATE blood_requests
         SET verification_status = 'verified', verified_by = ?, verified_at = NOW(), flagged_reason = NULL
         WHERE id = ?`,
        [req.user.id, requestId]
      );
      if (target.status === "Active") {
        const matchRes = await executeMatchingInTransaction(connection, target);
        pendingSocketEvents = matchRes.pendingSocketEvents;
      }
    } else if (action === "flag") {
      await connection.execute(
        `UPDATE blood_requests
         SET verification_status = 'flagged', status = 'Closed', flagged_reason = ?
         WHERE id = ?`,
        [reason ? String(reason).trim() : "Flagged by administrator", requestId]
      );
      await connection.execute(
        "UPDATE donor_requests SET response = 'Expired' WHERE request_id = ? AND response = 'Pending'",
        [requestId]
      );
      if (suspend_user) {
        await connection.execute(
          "UPDATE users SET is_active = 0 WHERE id = ? AND is_admin = 0",
          [target.patient_user_id]
        );
      }
    } else if (action === "close") {
      await connection.execute(
        "UPDATE blood_requests SET status = 'Closed' WHERE id = ?",
        [requestId]
      );
      await connection.execute(
        "UPDATE donor_requests SET response = 'Expired' WHERE request_id = ? AND response = 'Pending'",
        [requestId]
      );
    }

    await connection.commit();
    inTransaction = false;

    emitPendingSocketNotifications(req.app.locals.io || null, pendingSocketEvents);

    await recordAuditLog({
      actorUserId: req.user.id,
      action: `admin.request_${action}`,
      entityType: "blood_request",
      entityId: requestId,
      metadata: {
        request_code: target.request_code,
        reason: reason || null,
        suspend_user: Boolean(suspend_user),
      },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: `Request ${target.request_code} moderated (${action}).`,
    });
  } catch (error) {
    if (inTransaction && connection) {
      try {
        await connection.rollback();
      } catch (rollbackErr) {
        console.error("Rollback error:", rollbackErr.message);
      }
    }
    console.error("Moderate request error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to moderate blood request.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

export const resetUserPassword = async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid user ID." });
    }

    const [rows] = await pool.execute(
      "SELECT id, email, is_admin FROM users WHERE id = ? LIMIT 1",
      [targetId]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    if (rows[0].is_admin) {
      return res.status(403).json({
        success: false,
        message: "Administrator passwords cannot be reset via this endpoint.",
      });
    }

    const tempPassword = generateTemporaryPassword();
    const hash = await bcrypt.hash(tempPassword, BCRYPT_ROUNDS);

    await pool.execute(
      `UPDATE users
       SET password_hash = ?, must_change_password = 1, failed_login_attempts = 0, locked_until = NULL
       WHERE id = ?`,
      [hash, targetId]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "admin.password_reset",
      entityType: "user",
      entityId: targetId,
      metadata: { email: rows[0].email },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: `Temporary password generated for ${rows[0].email}. User must change it on next login.`,
      temporary_password: tempPassword,
    });
  } catch (error) {
    console.error("Admin reset password error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to reset user password.",
    });
  }
};
