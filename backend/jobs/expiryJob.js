import { pool } from "../config/db.js";

/**
 * Mark past-due Active blood requests and their Pending donor invitations as Expired.
 */
export async function runExpirySweep() {
  const [reqRes] = await pool.execute(
    `UPDATE blood_requests
     SET status = 'Expired'
     WHERE status = 'Active' AND expires_at IS NOT NULL AND expires_at <= NOW()`
  );

  await pool.execute(
    `UPDATE donor_requests dr
     INNER JOIN blood_requests br ON br.id = dr.request_id
     SET dr.response = 'Expired'
     WHERE dr.response = 'Pending' AND br.status <> 'Active'`
  );

  return reqRes.affectedRows || 0;
}

export function startExpiryScheduler(intervalMs = 5 * 60 * 1000) {
  const timer = setInterval(() => {
    runExpirySweep().catch((err) => {
      console.error("Expiry sweep error:", err.message);
    });
  }, intervalMs);

  // Do not prevent process exit (e.g. during tests)
  if (typeof timer.unref === "function") {
    timer.unref();
  }
  return timer;
}
