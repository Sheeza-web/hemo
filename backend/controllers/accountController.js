import { pool } from "../config/db.js";
import { loadUserContext } from "../utils/userContext.js";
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

export const getProfile = async (req, res) => {
  return res.status(200).json({
    success: true,
    user: req.user,
  });
};

export const switchMode = async (req, res) => {
  try {
    const { active_mode } = req.body || {};

    if (active_mode !== "patient" && active_mode !== "donor") {
      return res.status(400).json({
        success: false,
        message: "Mode must be either 'patient' or 'donor'.",
      });
    }

    if (active_mode === "donor" && !req.user.has_donor_profile) {
      return res.status(400).json({
        success: false,
        code: "DONOR_PROFILE_REQUIRED",
        message: "Activate your donor profile before switching to donor mode.",
      });
    }

    await pool.execute("UPDATE users SET active_mode = ? WHERE id = ?", [
      active_mode,
      req.user.id,
    ]);

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "account.mode_switched",
      entityType: "user",
      entityId: req.user.id,
      metadata: { active_mode },
      ipAddress: req.ip,
    });

    const user = await loadUserContext(req.user.id);
    return res.status(200).json({
      success: true,
      message: `Switched to ${active_mode} mode.`,
      user,
    });
  } catch (error) {
    console.error("Switch mode error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to switch account mode.",
    });
  }
};

export const activateDonorProfile = async (req, res) => {
  let connection;
  let inTransaction = false;

  try {
    const { blood_group, area_name, latitude, longitude } = req.body || {};

    if (!blood_group || !VALID_BLOOD_GROUPS.has(blood_group)) {
      return res.status(400).json({
        success: false,
        message: "A valid blood group is required (e.g. O+, B-, AB+).",
      });
    }

    const parsedLat = parseCoordinate(latitude, -90, 90);
    const parsedLon = parseCoordinate(longitude, -180, 180);
    if (Number.isNaN(parsedLat) || Number.isNaN(parsedLon)) {
      return res.status(400).json({
        success: false,
        message: "Invalid latitude or longitude coordinates.",
      });
    }

    const normalizedArea = area_name ? String(area_name).trim() || null : null;

    connection = await pool.getConnection();
    await connection.beginTransaction();
    inTransaction = true;

    const [existing] = await connection.execute(
      "SELECT id FROM donor_profiles WHERE user_id = ? FOR UPDATE",
      [req.user.id]
    );

    const isNew = existing.length === 0;
    if (isNew) {
      await connection.execute(
        `INSERT INTO donor_profiles
         (user_id, blood_group, is_available, is_verified, area_name, latitude, longitude, consent_accepted_at)
         VALUES (?, ?, 1, 0, ?, ?, ?, NOW())`,
        [req.user.id, blood_group, normalizedArea, parsedLat, parsedLon]
      );
    } else {
      await connection.execute(
        `UPDATE donor_profiles
         SET blood_group = ?,
             area_name = COALESCE(?, area_name),
             latitude = COALESCE(?, latitude),
             longitude = COALESCE(?, longitude),
             consent_accepted_at = COALESCE(consent_accepted_at, NOW())
         WHERE user_id = ?`,
        [blood_group, normalizedArea, parsedLat, parsedLon, req.user.id]
      );
    }

    await connection.execute(
      "UPDATE users SET active_mode = 'donor' WHERE id = ?",
      [req.user.id]
    );

    await connection.commit();
    inTransaction = false;

    await recordAuditLog({
      actorUserId: req.user.id,
      action: isNew ? "account.donor_activated" : "account.donor_updated",
      entityType: "donor_profile",
      entityId: req.user.id,
      metadata: { blood_group, area_name: normalizedArea },
      ipAddress: req.ip,
    });

    const user = await loadUserContext(req.user.id);
    return res.status(isNew ? 201 : 200).json({
      success: true,
      message: isNew
        ? "Donor mode activated!"
        : "Donor profile updated and switched to donor mode.",
      user,
    });
  } catch (error) {
    if (inTransaction && connection) {
      try {
        await connection.rollback();
      } catch (rollbackErr) {
        console.error("Rollback error:", rollbackErr.message);
      }
    }
    console.error("Activate donor profile error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to activate donor mode.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

export const updateDonorAvailability = async (req, res) => {
  try {
    if (!req.user.has_donor_profile) {
      return res.status(400).json({
        success: false,
        code: "DONOR_PROFILE_REQUIRED",
        message: "Activate your donor profile first.",
      });
    }

    const rawAvailable = req.body?.is_available ?? req.body?.available;
    if (
      rawAvailable !== 0 &&
      rawAvailable !== 1 &&
      rawAvailable !== false &&
      rawAvailable !== true
    ) {
      return res.status(400).json({
        success: false,
        message: "is_available must be a boolean or 0/1.",
      });
    }

    const nextAvailable = rawAvailable === 1 || rawAvailable === true ? 1 : 0;

    await pool.execute(
      "UPDATE donor_profiles SET is_available = ? WHERE user_id = ?",
      [nextAvailable, req.user.id]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "donor.availability_updated",
      entityType: "donor_profile",
      entityId: req.user.donor_profile.id,
      metadata: { is_available: Boolean(nextAvailable) },
      ipAddress: req.ip,
    });

    const user = await loadUserContext(req.user.id);
    return res.status(200).json({
      success: true,
      message: nextAvailable
        ? "You are now marked as available to donate."
        : "You are now marked as unavailable.",
      user,
    });
  } catch (error) {
    console.error("Update donor availability error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update donor availability.",
    });
  }
};

const VALID_LANGUAGES = new Set(["en", "ur", "ps"]);

export const updatePreferredLanguage = async (req, res) => {
  try {
    const { preferred_language } = req.body || {};
    if (!preferred_language || !VALID_LANGUAGES.has(preferred_language)) {
      return res.status(400).json({
        success: false,
        message: "Language must be 'en', 'ur', or 'ps'.",
      });
    }

    await pool.execute(
      "UPDATE users SET preferred_language = ? WHERE id = ?",
      [preferred_language, req.user.id]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "account.language_updated",
      entityType: "user",
      entityId: req.user.id,
      metadata: { preferred_language },
      ipAddress: req.ip,
    });

    const user = await loadUserContext(req.user.id);
    return res.status(200).json({
      success: true,
      message: "Language preference updated.",
      user,
    });
  } catch (error) {
    console.error("Update language error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update language preference.",
    });
  }
};
