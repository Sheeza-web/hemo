import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { pool } from "../config/db.js";
import { loadUserContext } from "../utils/userContext.js";
import { recordAuditLog } from "../utils/auditLog.js";
import { validatePasswordStrength } from "../utils/passwordPolicy.js";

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
const PUBLIC_ROLES = new Set(["patient", "donor"]);
const BCRYPT_ROUNDS = 12;

function signAuthToken(user) {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured.");
  }

  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      is_admin: Boolean(user.is_admin),
    },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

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

export const register = async (req, res) => {
  let connection;
  let inTransaction = false;

  try {
    const {
      name,
      email,
      phone,
      password,
      role = "patient",
      blood_group,
      location_name,
      area_name,
      latitude,
      longitude,
    } = req.body || {};

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required.",
      });
    }

    const trimmedName = String(name).trim();
    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedPhone = phone ? String(phone).trim() : null;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address.",
      });
    }

    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return res.status(400).json({
        success: false,
        message: pwCheck.message,
      });
    }

    if (!PUBLIC_ROLES.has(role)) {
      await recordAuditLog({
        action: "auth.blocked_self_registration",
        entityType: "user",
        metadata: { attempted_role: role, email: normalizedEmail },
        ipAddress: req.ip,
      });

      return res.status(403).json({
        success: false,
        message:
          "Organization and admin accounts cannot be self-registered. Please contact an administrator.",
      });
    }

    if (role === "donor") {
      if (!blood_group || !VALID_BLOOD_GROUPS.has(blood_group)) {
        return res.status(400).json({
          success: false,
          message: "A valid blood group is required for donors.",
        });
      }
    }

    const parsedLat = parseCoordinate(latitude, -90, 90);
    const parsedLon = parseCoordinate(longitude, -180, 180);
    if (Number.isNaN(parsedLat) || Number.isNaN(parsedLon)) {
      return res.status(400).json({
        success: false,
        message: "Invalid latitude or longitude coordinates.",
      });
    }

    const passwordHash = await bcrypt.hash(String(password), BCRYPT_ROUNDS);

    connection = await pool.getConnection();
    await connection.beginTransaction();
    inTransaction = true;

    const [existing] = await connection.execute(
      "SELECT id FROM users WHERE email = ?",
      [normalizedEmail]
    );

    if (existing.length > 0) {
      await connection.rollback();
      inTransaction = false;
      return res.status(409).json({
        success: false,
        message: "Email is already registered.",
      });
    }

    const activeMode = role === "donor" ? "donor" : "patient";

    const [userResult] = await connection.execute(
      `INSERT INTO users (name, email, phone, password_hash, is_active, is_admin, active_mode, preferred_language)
       VALUES (?, ?, ?, ?, 1, 0, ?, 'en')`,
      [trimmedName, normalizedEmail, normalizedPhone, passwordHash, activeMode]
    );

    const userId = userResult.insertId;

    if (role === "donor") {
      const resolvedArea = (area_name || location_name || "").trim() || null;
      await connection.execute(
        `INSERT INTO donor_profiles
         (user_id, blood_group, is_available, is_verified, area_name, latitude, longitude, consent_accepted_at)
         VALUES (?, ?, 1, 0, ?, ?, ?, NOW())`,
        [userId, blood_group, resolvedArea, parsedLat, parsedLon]
      );
    }

    await connection.commit();
    inTransaction = false;

    const user = await loadUserContext(userId);
    const token = signAuthToken(user);

    await recordAuditLog({
      actorUserId: userId,
      action: "auth.register",
      entityType: "user",
      entityId: userId,
      metadata: { role: activeMode },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      success: true,
      message: "Registration successful!",
      token,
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

    if (error?.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "Email is already registered.",
      });
    }

    console.error("Register error:", error);
    return res.status(500).json({
      success: false,
      message: "Server error during registration.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

export const login = async (req, res) => {
  try {
    const rawIdentifier = req.body?.identifier ?? req.body?.email;
    const password = req.body?.password;

    if (!rawIdentifier || !password) {
      return res.status(400).json({
        success: false,
        message: "Email/phone and password are required.",
      });
    }

    const identifier = String(rawIdentifier).trim();
    const normalizedEmail = identifier.toLowerCase();

    const [rows] = await pool.execute(
      `SELECT id, email, password_hash, is_active, is_admin, failed_login_attempts, locked_until,
              (locked_until IS NOT NULL AND locked_until > NOW()) AS is_locked
       FROM users
       WHERE email = ? OR phone = ?
       LIMIT 1`,
      [normalizedEmail, identifier]
    );

    if (!rows.length) {
      await recordAuditLog({
        action: "auth.login_failed",
        entityType: "user",
        metadata: { identifier: normalizedEmail, reason: "not_found" },
        ipAddress: req.ip,
      });

      return res.status(401).json({
        success: false,
        message: "Invalid credentials.",
      });
    }

    const userRow = rows[0];

    if (Number(userRow.is_locked) === 1) {
      return res.status(423).json({
        success: false,
        code: "ACCOUNT_LOCKED",
        message: "Account temporarily locked due to too many failed login attempts. Try again later.",
      });
    }

    const isMatch = await bcrypt.compare(String(password), userRow.password_hash);

    if (!isMatch) {
      const nextAttempts = Number(userRow.failed_login_attempts || 0) + 1;
      const shouldLock = nextAttempts >= 5;
      await pool.execute(
        `UPDATE users
         SET failed_login_attempts = ?,
             locked_until = CASE WHEN ? THEN DATE_ADD(NOW(), INTERVAL 15 MINUTE) ELSE NULL END
         WHERE id = ?`,
        [nextAttempts, shouldLock ? 1 : 0, userRow.id]
      );

      await recordAuditLog({
        actorUserId: userRow.id,
        action: shouldLock ? "auth.account_locked" : "auth.login_failed",
        entityType: "user",
        entityId: userRow.id,
        metadata: { reason: "wrong_password", attempts: nextAttempts },
        ipAddress: req.ip,
      });

      return res.status(shouldLock ? 423 : 401).json({
        success: false,
        code: shouldLock ? "ACCOUNT_LOCKED" : "INVALID_CREDENTIALS",
        message: shouldLock
          ? "Account locked for 15 minutes due to repeated failed login attempts."
          : "Invalid credentials.",
      });
    }

    if (!userRow.is_active) {
      return res.status(403).json({
        success: false,
        message: "Your account is suspended. Contact an administrator.",
      });
    }

    if (Number(userRow.failed_login_attempts || 0) > 0 || userRow.locked_until) {
      await pool.execute(
        "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?",
        [userRow.id]
      );
    }

    const user = await loadUserContext(userRow.id);
    const token = signAuthToken(user);

    await recordAuditLog({
      actorUserId: user.id,
      action: "auth.login_success",
      entityType: "user",
      entityId: user.id,
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Login successful!",
      token,
      user,
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({
      success: false,
      message: "Server error during login.",
    });
  }
};

export const me = async (req, res) => {
  return res.status(200).json({
    success: true,
    user: req.user,
  });
};

export const changePassword = async (req, res) => {
  try {
    const { current_password, new_password } = req.body || {};
    if (!current_password || !new_password) {
      return res.status(400).json({
        success: false,
        message: "Current password and new password are required.",
      });
    }

    const pwCheck = validatePasswordStrength(new_password);
    if (!pwCheck.valid) {
      return res.status(400).json({
        success: false,
        message: pwCheck.message,
      });
    }

    const [rows] = await pool.execute(
      "SELECT id, password_hash FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    const currentValid = await bcrypt.compare(
      String(current_password),
      rows[0].password_hash
    );
    if (!currentValid) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    if (String(current_password) === String(new_password)) {
      return res.status(400).json({
        success: false,
        message: "New password must be different from your current password.",
      });
    }

    const newHash = await bcrypt.hash(String(new_password), BCRYPT_ROUNDS);
    await pool.execute(
      "UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?",
      [newHash, req.user.id]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "auth.password_changed",
      entityType: "user",
      entityId: req.user.id,
      ipAddress: req.ip,
    });

    const user = await loadUserContext(req.user.id);
    return res.status(200).json({
      success: true,
      message: "Password updated successfully.",
      user,
    });
  } catch (error) {
    console.error("Change password error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update password.",
    });
  }
};

export const forgotPassword = async (req, res) => {
  try {
    const rawIdentifier = req.body?.identifier ?? req.body?.email;
    if (!rawIdentifier || !String(rawIdentifier).trim()) {
      return res.status(400).json({
        success: false,
        message: "Please enter your email address or phone number.",
      });
    }

    const identifier = String(rawIdentifier).trim();
    const normalizedEmail = identifier.toLowerCase();

    const [rows] = await pool.execute(
      `SELECT id, name, email
       FROM users
       WHERE email = ? OR phone = ?
       LIMIT 1`,
      [normalizedEmail, identifier]
    );

    if (rows.length > 0) {
      const targetUser = rows[0];

      await recordAuditLog({
        actorUserId: targetUser.id,
        action: "auth.password_reset_requested",
        entityType: "user",
        entityId: targetUser.id,
        metadata: { email: targetUser.email },
        ipAddress: req.ip,
      });

      const [admins] = await pool.execute(
        "SELECT id FROM users WHERE is_admin = 1 AND is_active = 1"
      );

      for (const admin of admins) {
        await pool.execute(
          `INSERT INTO notifications (user_id, type, title, message, channel)
           VALUES (?, 'password_reset_request', 'Password Reset Requested', ?, 'in_app')`,
          [
            admin.id,
            `User ${targetUser.name} (${targetUser.email}) requested a password reset.`,
          ]
        );
      }
    }

    return res.status(200).json({
      success: true,
      message:
        "If an account matches that email or phone, a password reset request has been logged for administrator review.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to process password reset request.",
    });
  }
};
