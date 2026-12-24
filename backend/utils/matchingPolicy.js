import { pool } from "../config/db.js";

export const DEFAULT_MATCHING_POLICY = Object.freeze({
  require_verified_donors: true,
  cooldown_days: 90,
  max_radius_km: 50,
  wave_size_critical: 25,
  wave_size_urgent: 15,
  wave_size_normal: 10,
});

export async function getMatchingPolicy(connection = pool) {
  try {
    const [rows] = await connection.execute(
      `SELECT require_verified_donors, cooldown_days, max_radius_km,
              wave_size_critical, wave_size_urgent, wave_size_normal
       FROM matching_settings
       WHERE id = 1
       LIMIT 1`
    );
    if (!rows.length) {
      return { ...DEFAULT_MATCHING_POLICY };
    }
    const r = rows[0];
    return {
      require_verified_donors: Boolean(r.require_verified_donors),
      cooldown_days: Number(r.cooldown_days),
      max_radius_km: Number(r.max_radius_km),
      wave_size_critical: Number(r.wave_size_critical),
      wave_size_urgent: Number(r.wave_size_urgent),
      wave_size_normal: Number(r.wave_size_normal),
    };
  } catch {
    return { ...DEFAULT_MATCHING_POLICY };
  }
}

export function getWaveSizeForUrgency(urgency, policy) {
  if (urgency === "Critical") return policy.wave_size_critical;
  if (urgency === "Urgent") return policy.wave_size_urgent;
  return policy.wave_size_normal;
}

export function getNotificationCopyForRequest(request) {
  const areaText = request.area_name ? ` near ${request.area_name}` : "";
  if (request.urgency === "Critical") {
    return {
      title: `[CRITICAL] Immediate ${request.blood_group} Blood Needed (${request.request_code})`,
      message: `Critical emergency request for ${request.blood_group} blood${areaText}. Open Alerts to accept or decline. Coordination only; hospital screening applies.`,
    };
  }
  if (request.urgency === "Urgent") {
    return {
      title: `[URGENT] ${request.blood_group} Blood Request (${request.request_code})`,
      message: `Urgent request for ${request.blood_group} blood${areaText}. Open Alerts to accept or decline. Coordination only; hospital screening applies.`,
    };
  }
  return {
    title: `Blood Request Match: ${request.blood_group} (${request.request_code})`,
    message: `A scheduled request for ${request.blood_group} blood${areaText} matches your profile. Open Alerts to accept or decline. Coordination only; hospital screening applies.`,
  };
}

/**
 * Anonymize a donor's full name to First Name + Last Initial (e.g. "Bilal Ahmad" -> "Bilal A.").
 */
export function anonymizeName(fullName) {
  if (!fullName) return "Donor";
  const parts = String(fullName).trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

/**
 * Convert an exact distance in km into a privacy-preserving distance band.
 */
export function toDistanceBand(distanceKm) {
  if (distanceKm === null || distanceKm === undefined) {
    return "Location unavailable";
  }
  const d = Number(distanceKm);
  if (!Number.isFinite(d)) return "Location unavailable";
  if (d < 2) return "< 2 km";
  if (d < 5) return "2–5 km";
  if (d < 10) return "5–10 km";
  if (d < 20) return "10–20 km";
  return "> 20 km";
}
