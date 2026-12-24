import { pool } from "../config/db.js";

/**
 * Persist an in-app notification in MySQL and track delivery status:
 *   created -> emitted (when user has an active socket) -> read
 *   or failed (if socket emit throws)
 */
export async function createNotification({
  userId,
  requestId = null,
  type,
  title,
  message,
  io = null,
}) {
  const [result] = await pool.execute(
    `INSERT INTO notifications (user_id, request_id, type, title, message, channel, delivery_status)
     VALUES (?, ?, ?, ?, ?, 'in_app', 'created')`,
    [userId, requestId, type, title, message]
  );

  let deliveryStatus = "created";
  let emittedAt = null;
  let deliveryError = null;

  const notification = {
    id: result.insertId,
    user_id: userId,
    request_id: requestId,
    type,
    title,
    message,
    channel: "in_app",
    is_read: 0,
    delivery_status: deliveryStatus,
    emitted_at: emittedAt,
    delivery_error: deliveryError,
    created_at: new Date().toISOString(),
  };

  if (io) {
    const roomName = `user:${userId}`;
    const room = io.sockets?.adapter?.rooms?.get(roomName);
    const hasOnlineSocket = Boolean(room && room.size > 0);

    if (hasOnlineSocket) {
      try {
        io.to(roomName).emit("notification:new", {
          ...notification,
          delivery_status: "emitted",
        });
        deliveryStatus = "emitted";
        emittedAt = new Date().toISOString();
        await pool.execute(
          `UPDATE notifications
           SET delivery_status = 'emitted', emitted_at = NOW(), delivery_error = NULL
           WHERE id = ?`,
          [result.insertId]
        );
      } catch (err) {
        deliveryStatus = "failed";
        deliveryError = String(err?.message || "Socket emit failed").slice(0, 255);
        await pool.execute(
          `UPDATE notifications
           SET delivery_status = 'failed', delivery_error = ?
           WHERE id = ?`,
          [deliveryError, result.insertId]
        );
      }
    }
  }

  return {
    ...notification,
    delivery_status: deliveryStatus,
    emitted_at: emittedAt,
    delivery_error: deliveryError,
  };
}
