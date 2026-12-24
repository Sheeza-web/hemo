import { haversineKm } from "../controllers/donorController.js";
import { getCompatibleDonorGroups } from "./bloodCompatibility.js";
import {
  anonymizeName,
  getMatchingPolicy,
  getNotificationCopyForRequest,
  getWaveSizeForUrgency,
  toDistanceBand,
} from "./matchingPolicy.js";

/**
 * Run deterministic, transactional donor matching for an Active blood request.
 * Inserts donor_requests (INSERT IGNORE) and in-app notifications inside `connection`.
 * Returns { matchedDonors, pendingSocketEvents } — caller emits socket events AFTER commit.
 */
export async function executeMatchingInTransaction(connection, request, options = {}) {
  const { forceErrorForTest = false } = options;
  const policy = await getMatchingPolicy(connection);
  const compatibleGroups = getCompatibleDonorGroups(request.blood_group);

  if (compatibleGroups.length === 0) {
    return {
      compatibleGroups: [],
      matchedDonors: [],
      pendingSocketEvents: [],
      policy,
    };
  }

  const placeholders = compatibleGroups.map(() => "?").join(",");
  const conditions = [
    "u.is_active = 1",
    "dp.is_available = 1",
    "dp.user_id <> ?",
    `dp.blood_group IN (${placeholders})`,
    "(dp.last_donated_at IS NULL OR dp.last_donated_at <= DATE_SUB(CURDATE(), INTERVAL ? DAY))",
  ];
  const params = [request.patient_user_id, ...compatibleGroups, policy.cooldown_days];

  if (policy.require_verified_donors) {
    conditions.push("dp.is_verified = 1");
  }

  const [donorRows] = await connection.execute(
    `SELECT
       dp.id AS donor_profile_id,
       dp.user_id,
       u.name,
       dp.blood_group,
       dp.is_available,
       dp.is_verified,
       dp.area_name,
       dp.latitude,
       dp.longitude
     FROM donor_profiles dp
     INNER JOIN users u ON u.id = dp.user_id
     WHERE ${conditions.join(" AND ")}`,
    params
  );

  const requestHasCoords =
    request.latitude !== null &&
    request.latitude !== undefined &&
    request.longitude !== null &&
    request.longitude !== undefined;

  let eligible = donorRows
    .map((d) => {
      const donorHasCoords = d.latitude !== null && d.longitude !== null;
      const distanceKm =
        requestHasCoords && donorHasCoords
          ? haversineKm(request.latitude, request.longitude, d.latitude, d.longitude)
          : null;

      return {
        donor_profile_id: d.donor_profile_id,
        user_id: d.user_id,
        display_name: anonymizeName(d.name),
        blood_group: d.blood_group,
        exact_match: d.blood_group === request.blood_group,
        is_verified: Boolean(d.is_verified),
        area_name: d.area_name,
        distance_km: distanceKm,
        distance_band: toDistanceBand(distanceKm),
        location_status: distanceKm !== null ? "ok" : "location_unavailable",
      };
    })
    .filter((d) => {
      if (
        requestHasCoords &&
        d.distance_km !== null &&
        policy.max_radius_km > 0 &&
        d.distance_km > policy.max_radius_km
      ) {
        return false;
      }
      return true;
    });

  // Ranking policy (explicit):
  // 1. Closest known distance (nulls last)
  // 2. Exact blood group match before compatible
  // 3. Verified donors first
  eligible.sort((a, b) => {
    if (a.distance_km !== null && b.distance_km !== null) {
      if (a.distance_km !== b.distance_km) return a.distance_km - b.distance_km;
    } else if (a.distance_km !== null) {
      return -1;
    } else if (b.distance_km !== null) {
      return 1;
    }
    if (a.exact_match !== b.exact_match) return a.exact_match ? -1 : 1;
    if (a.is_verified !== b.is_verified) return a.is_verified ? -1 : 1;
    return a.display_name.localeCompare(b.display_name);
  });

  const waveLimit = getWaveSizeForUrgency(request.urgency, policy);
  const waveDonors = eligible.slice(0, waveLimit);
  const copy = getNotificationCopyForRequest(request);
  const pendingSocketEvents = [];

  if (request.status === "Active" && waveDonors.length > 0) {
    for (const m of waveDonors) {
      const [ins] = await connection.execute(
        `INSERT IGNORE INTO donor_requests (request_id, donor_profile_id, distance_km, response, donation_status)
         VALUES (?, ?, ?, 'Pending', 'None')`,
        [request.id, m.donor_profile_id, m.distance_km]
      );

      if (ins.affectedRows > 0) {
        const [notifRes] = await connection.execute(
          `INSERT INTO notifications (user_id, request_id, type, title, message, channel)
           VALUES (?, ?, 'match_alert', ?, ?, 'in_app')`,
          [m.user_id, request.id, copy.title, copy.message]
        );
        pendingSocketEvents.push({
          userId: m.user_id,
          notification: {
            id: notifRes.insertId,
            user_id: m.user_id,
            request_id: request.id,
            type: "match_alert",
            title: copy.title,
            message: copy.message,
            channel: "in_app",
            is_read: 0,
            created_at: new Date().toISOString(),
          },
        });
      }
    }

    if (forceErrorForTest) {
      throw new Error("Simulated matching failure for transaction rollback test.");
    }
  }

  return {
    compatibleGroups,
    matchedDonors: waveDonors,
    pendingSocketEvents,
    policy,
  };
}

export function emitPendingSocketNotifications(io, pendingSocketEvents) {
  if (!io || !Array.isArray(pendingSocketEvents)) return;
  for (const evt of pendingSocketEvents) {
    io.to(`user:${evt.userId}`).emit("notification:new", evt.notification);
  }
}
