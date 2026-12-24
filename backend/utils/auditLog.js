import { pool } from "../config/db.js";

/**
 * Record a security or domain audit event without breaking the primary request if logging fails.
 */
export async function recordAuditLog({
  actorUserId = null,
  action,
  entityType,
  entityId = null,
  metadata = null,
  ipAddress = null,
}) {
  try {
    await pool.execute(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        actorUserId,
        action,
        entityType,
        entityId != null ? String(entityId) : null,
        metadata ? JSON.stringify(metadata) : null,
        ipAddress,
      ]
    );
  } catch (err) {
    console.error("Audit log write failed:", err.message);
  }
}
