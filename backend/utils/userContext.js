import { pool } from "../config/db.js";

/**
 * Load a user's full account context: base profile, optional donor_profile, and organization memberships.
 * Returns null if the user does not exist.
 */
export async function loadUserContext(userId, connection = pool) {
  const [userRows] = await connection.execute(
    `SELECT id, name, email, phone, is_active, is_verified, is_admin, must_change_password, active_mode, preferred_language, created_at
     FROM users
     WHERE id = ?`,
    [userId]
  );

  if (!userRows.length) {
    return null;
  }

  const user = userRows[0];

  const [donorRows] = await connection.execute(
    `SELECT id, blood_group, is_available, is_verified, area_name, latitude, longitude, last_donated_at
     FROM donor_profiles
     WHERE user_id = ?`,
    [userId]
  );

  const [orgRows] = await connection.execute(
    `SELECT om.organization_id, om.member_role, o.name AS organization_name, o.type AS organization_type, o.status AS organization_status
     FROM organization_members om
     INNER JOIN organizations o ON o.id = om.organization_id
     WHERE om.user_id = ? AND om.is_active = 1`,
    [userId]
  );

  const donorProfile = donorRows[0] || null;
  const organizations = orgRows.map((row) => ({
    id: row.organization_id,
    name: row.organization_name,
    type: row.organization_type,
    status: row.organization_status,
    member_role: row.member_role,
  }));

  const isVerifiedAccount = Boolean(
    user.is_verified ||
      user.is_admin ||
      donorProfile?.is_verified ||
      organizations.some((o) => o.status === "verified")
  );

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    is_active: Boolean(user.is_active),
    is_verified: isVerifiedAccount,
    is_admin: Boolean(user.is_admin),
    must_change_password: Boolean(user.must_change_password),
    active_mode: user.active_mode,
    preferred_language: user.preferred_language,
    has_donor_profile: Boolean(donorProfile),
    donor_profile: donorProfile,
    organizations,
    created_at: user.created_at,
  };
}
