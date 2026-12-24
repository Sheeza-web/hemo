import { pool } from "../config/db.js";
import { loadUserContext } from "../utils/userContext.js";
import { recordAuditLog } from "../utils/auditLog.js";
import { anonymizeName, toDistanceBand } from "../utils/matchingPolicy.js";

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

export function haversineKm(lat1, lon1, lat2, lon2) {
  if (
    lat1 === null ||
    lon1 === null ||
    lat2 === null ||
    lon2 === null ||
    lat1 === undefined ||
    lon1 === undefined ||
    lat2 === undefined ||
    lon2 === undefined
  ) {
    return null;
  }
  const a1 = Number(lat1);
  const o1 = Number(lon1);
  const a2 = Number(lat2);
  const o2 = Number(lon2);
  if (
    !Number.isFinite(a1) ||
    !Number.isFinite(o1) ||
    !Number.isFinite(a2) ||
    !Number.isFinite(o2)
  ) {
    return null;
  }

  const R = 6371;
  const dLat = ((a2 - a1) * Math.PI) / 180;
  const dLon = ((o2 - o1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((a1 * Math.PI) / 180) *
      Math.cos((a2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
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

export const listDonors = async (req, res) => {
  try {
    const { blood_group, available, lat, lon, radius } = req.query;

    const userLat = parseCoordinate(lat, -90, 90);
    const userLon = parseCoordinate(lon, -180, 180);
    if (Number.isNaN(userLat) || Number.isNaN(userLon)) {
      return res.status(400).json({
        success: false,
        message: "Invalid lat or lon query coordinates.",
      });
    }

    const hasUserCoords = userLat !== null && userLon !== null;
    const radiusKm =
      radius !== undefined && radius !== "" ? Number(radius) : null;

    const conditions = ["u.is_active = 1"];
    const params = [];

    if (blood_group && VALID_BLOOD_GROUPS.has(blood_group)) {
      conditions.push("dp.blood_group = ?");
      params.push(blood_group);
    }

    if (available === "1" || available === "true") {
      conditions.push("dp.is_available = 1");
    }

    const [rows] = await pool.execute(
      `SELECT
         dp.id,
         u.name,
         dp.blood_group,
         dp.is_available,
         dp.is_verified,
         dp.area_name,
         dp.latitude,
         dp.longitude
       FROM donor_profiles dp
       INNER JOIN users u ON u.id = dp.user_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY dp.is_verified DESC, dp.is_available DESC, u.name ASC`,
      params
    );

    let donors = rows.map((d) => {
      const exactKm = hasUserCoords
        ? haversineKm(userLat, userLon, d.latitude, d.longitude)
        : null;
      return {
        id: d.id,
        display_name: anonymizeName(d.name),
        blood_group: d.blood_group,
        is_available: Boolean(d.is_available),
        is_verified: Boolean(d.is_verified),
        area_name: d.area_name,
        distance_band: toDistanceBand(exactKm),
        _sort_km: exactKm,
      };
    });

    if (hasUserCoords && radiusKm !== null && Number.isFinite(radiusKm) && radiusKm > 0) {
      donors = donors.filter(
        (d) => d._sort_km !== null && d._sort_km <= radiusKm
      );
      donors.sort((a, b) => a._sort_km - b._sort_km);
    }

    const sanitizedDonors = donors.map(({ _sort_km, ...rest }) => rest);

    return res.status(200).json({
      success: true,
      origin_available: hasUserCoords,
      donors: sanitizedDonors,
    });
  } catch (error) {
    console.error("List donors error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load donors.",
    });
  }
};

export const updateMyDonorLocation = async (req, res) => {
  try {
    if (!req.user.has_donor_profile) {
      return res.status(400).json({
        success: false,
        code: "DONOR_PROFILE_REQUIRED",
        message: "Activate your donor profile first.",
      });
    }

    const { area_name, latitude, longitude } = req.body || {};
    const parsedLat = parseCoordinate(latitude, -90, 90);
    const parsedLon = parseCoordinate(longitude, -180, 180);

    if (Number.isNaN(parsedLat) || Number.isNaN(parsedLon)) {
      return res.status(400).json({
        success: false,
        message: "Invalid latitude or longitude coordinates.",
      });
    }

    const normalizedArea = area_name !== undefined ? String(area_name).trim() || null : req.user.donor_profile.area_name;

    await pool.execute(
      `UPDATE donor_profiles
       SET area_name = ?, latitude = ?, longitude = ?
       WHERE user_id = ?`,
      [normalizedArea, parsedLat, parsedLon, req.user.id]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "donor.location_updated",
      entityType: "donor_profile",
      entityId: req.user.donor_profile.id,
      metadata: {
        area_name: normalizedArea,
        has_coordinates: parsedLat !== null && parsedLon !== null,
      },
      ipAddress: req.ip,
    });

    const user = await loadUserContext(req.user.id);
    return res.status(200).json({
      success: true,
      message: "Donor location updated.",
      user,
    });
  } catch (error) {
    console.error("Update donor location error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update donor location.",
    });
  }
};

export const getMyDonationHistory = async (req, res) => {
  try {
    if (!req.user.has_donor_profile) {
      return res.status(200).json({
        success: true,
        history: [],
      });
    }

    const [rows] = await pool.execute(
      `SELECT
         dr.id,
         dr.request_id,
         br.request_code,
         br.blood_group,
         br.units_needed,
         br.urgency,
         br.status AS request_status,
         COALESCE(f.name, br.area_name) AS location_label,
         dr.distance_km,
         dr.response,
         dr.donation_status,
         dr.responded_at,
         dr.confirmed_at,
         dr.created_at
       FROM donor_requests dr
       INNER JOIN blood_requests br ON br.id = dr.request_id
       LEFT JOIN facilities f ON f.id = br.facility_id
       WHERE dr.donor_profile_id = ?
       ORDER BY dr.created_at DESC, dr.id DESC`,
      [req.user.donor_profile.id]
    );

    return res.status(200).json({
      success: true,
      history: rows,
    });
  } catch (error) {
    console.error("Get donor history error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load donation history.",
    });
  }
};
