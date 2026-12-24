import jwt from "jsonwebtoken";
import { pool } from "../config/db.js";
import { recordAuditLog } from "../utils/auditLog.js";

const VALID_PLACEMENTS = new Set(["sidebar", "banner"]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function extractSessionId(req) {
  const raw = req.body?.session_id ?? req.headers["x-session-id"] ?? "";
  const sessionId = String(raw).trim();
  if (!sessionId || sessionId.length > 100) {
    return null;
  }
  return sessionId;
}

function extractOptionalUserId(req) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token || !process.env.JWT_SECRET) return null;
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const id = Number(payload?.sub || payload?.id);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function computeCtr(impressions, clicks) {
  if (!impressions || impressions <= 0) return 0;
  return Number(((clicks / impressions) * 100).toFixed(2));
}

async function recordUniqueAdEvent(req, res, eventType) {
  const adId = Number(req.params.id);
  if (!Number.isInteger(adId) || adId <= 0) {
    return res.status(400).json({ success: false, message: "Invalid ad ID." });
  }

  const sessionId = extractSessionId(req);
  if (!sessionId) {
    return res.status(400).json({
      success: false,
      code: "SESSION_ID_REQUIRED",
      message: "A valid session_id (1-100 chars) is required to track ad events.",
    });
  }

  const [adRows] = await pool.execute(
    "SELECT id FROM ads WHERE id = ? AND is_active = 1 LIMIT 1",
    [adId]
  );
  if (!adRows.length) {
    return res.status(404).json({ success: false, message: "Ad not found or inactive." });
  }

  const userId = extractOptionalUserId(req);

  const [insertRes] = await pool.execute(
    `INSERT IGNORE INTO ad_events (ad_id, event_type, session_id, user_id, event_date)
     VALUES (?, ?, ?, ?, CURDATE())`,
    [adId, eventType, sessionId, userId]
  );

  const counted = insertRes.affectedRows === 1;
  if (counted) {
    const column = eventType === "click" ? "clicks_count" : "impressions_count";
    await pool.execute(`UPDATE ads SET ${column} = ${column} + 1 WHERE id = ?`, [adId]);
  }

  return res.status(200).json({
    success: true,
    counted,
    duplicate: !counted,
  });
}

export const listActiveAds = async (req, res) => {
  try {
    const { placement } = req.query;
    const conditions = [
      "is_active = 1",
      "(starts_at IS NULL OR starts_at <= CURDATE())",
      "(ends_at IS NULL OR ends_at >= CURDATE())",
    ];
    const params = [];

    if (placement && VALID_PLACEMENTS.has(placement)) {
      conditions.push("placement = ?");
      params.push(placement);
    }

    const [ads] = await pool.execute(
      `SELECT id, advertiser_name, title, subtitle, specialty, image_url, target_url, placement, starts_at, ends_at
       FROM ads
       WHERE ${conditions.join(" AND ")}
       ORDER BY id ASC`,
      params
    );

    return res.status(200).json({
      success: true,
      ads,
    });
  } catch (error) {
    console.error("List active ads error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load sponsored banners.",
    });
  }
};

export const recordAdImpression = async (req, res) => {
  try {
    return await recordUniqueAdEvent(req, res, "impression");
  } catch (error) {
    console.error("Ad impression error:", error);
    return res.status(500).json({ success: false, message: "Failed to record impression." });
  }
};

export const recordAdClick = async (req, res) => {
  try {
    return await recordUniqueAdEvent(req, res, "click");
  } catch (error) {
    console.error("Ad click error:", error);
    return res.status(500).json({ success: false, message: "Failed to record click." });
  }
};

export const adminAdReport = async (req, res) => {
  try {
    const { from, to, format } = req.query;
    const dateConditions = [];
    const dateParams = [];

    if (from && ISO_DATE_RE.test(String(from))) {
      dateConditions.push("e.event_date >= ?");
      dateParams.push(String(from));
    }
    if (to && ISO_DATE_RE.test(String(to))) {
      dateConditions.push("e.event_date <= ?");
      dateParams.push(String(to));
    }

    const joinFilter = dateConditions.length ? ` AND ${dateConditions.join(" AND ")}` : "";
    const whereFilter = dateConditions.length ? `WHERE ${dateConditions.join(" AND ")}` : "";

    const [campaigns] = await pool.execute(
      `SELECT a.id AS ad_id, a.advertiser_name, a.title, a.specialty, a.placement,
              a.starts_at, a.ends_at, a.is_active,
              SUM(CASE WHEN e.event_type = 'impression' THEN 1 ELSE 0 END) AS impressions,
              SUM(CASE WHEN e.event_type = 'click' THEN 1 ELSE 0 END) AS clicks
       FROM ads a
       LEFT JOIN ad_events e ON e.ad_id = a.id${joinFilter}
       GROUP BY a.id
       ORDER BY a.id DESC`,
      dateParams
    );

    const summary = campaigns.map((row) => {
      const impressions = Number(row.impressions || 0);
      const clicks = Number(row.clicks || 0);
      return {
        ...row,
        is_active: Boolean(row.is_active),
        impressions,
        clicks,
        ctr_percent: computeCtr(impressions, clicks),
      };
    });

    const [dailyRows] = await pool.execute(
      `SELECT DATE_FORMAT(e.event_date, '%Y-%m-%d') AS event_date,
              e.ad_id, a.advertiser_name, a.title,
              SUM(CASE WHEN e.event_type = 'impression' THEN 1 ELSE 0 END) AS impressions,
              SUM(CASE WHEN e.event_type = 'click' THEN 1 ELSE 0 END) AS clicks
       FROM ad_events e
       INNER JOIN ads a ON a.id = e.ad_id
       ${whereFilter}
       GROUP BY e.event_date, e.ad_id
       ORDER BY e.event_date DESC, e.ad_id ASC`,
      dateParams
    );

    const daily = dailyRows.map((row) => {
      const impressions = Number(row.impressions || 0);
      const clicks = Number(row.clicks || 0);
      return {
        ...row,
        impressions,
        clicks,
        ctr_percent: computeCtr(impressions, clicks),
      };
    });

    const totalsImpressions = summary.reduce((acc, r) => acc + r.impressions, 0);
    const totalsClicks = summary.reduce((acc, r) => acc + r.clicks, 0);

    if (String(format).toLowerCase() === "csv") {
      const header = [
        "event_date",
        "ad_id",
        "advertiser_name",
        "title",
        "impressions",
        "clicks",
        "ctr_percent",
      ].join(",");
      const lines = daily.map((r) =>
        [
          r.event_date,
          r.ad_id,
          r.advertiser_name,
          r.title,
          r.impressions,
          r.clicks,
          r.ctr_percent,
        ]
          .map(escapeCsvCell)
          .join(",")
      );
      const csv = [header, ...lines].join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="hemo-ad-report.csv"');
      return res.status(200).send(csv);
    }

    return res.status(200).json({
      success: true,
      filters: { from: from || null, to: to || null },
      totals: {
        impressions: totalsImpressions,
        clicks: totalsClicks,
        ctr_percent: computeCtr(totalsImpressions, totalsClicks),
      },
      campaigns: summary,
      daily,
    });
  } catch (error) {
    console.error("Admin ad report error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to generate advertisement report.",
    });
  }
};

export const adminListAds = async (req, res) => {
  try {
    const [ads] = await pool.execute(
      `SELECT id, advertiser_name, title, subtitle, specialty, image_url, target_url, placement,
              starts_at, ends_at, is_active, impressions_count, clicks_count, created_at
       FROM ads
       ORDER BY id DESC`
    );

    return res.status(200).json({
      success: true,
      ads,
    });
  } catch (error) {
    console.error("Admin list ads error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load ads.",
    });
  }
};

export const adminCreateAd = async (req, res) => {
  try {
    const {
      advertiser_name,
      title,
      subtitle,
      specialty,
      image_url,
      target_url,
      placement = "sidebar",
      starts_at,
      ends_at,
      is_active = true,
    } = req.body || {};

    if (!advertiser_name || !String(advertiser_name).trim() || !title || !String(title).trim()) {
      return res.status(400).json({
        success: false,
        message: "Advertiser name and title are required.",
      });
    }

    if (!VALID_PLACEMENTS.has(placement)) {
      return res.status(400).json({
        success: false,
        message: "Placement must be 'sidebar' or 'banner'.",
      });
    }

    const activeVal = is_active === false || is_active === 0 ? 0 : 1;

    const [ins] = await pool.execute(
      `INSERT INTO ads
       (advertiser_name, title, subtitle, specialty, image_url, target_url, placement, starts_at, ends_at, is_active, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(advertiser_name).trim(),
        String(title).trim(),
        subtitle ? String(subtitle).trim() : null,
        specialty ? String(specialty).trim() : null,
        image_url ? String(image_url).trim() : null,
        target_url ? String(target_url).trim() : null,
        placement,
        starts_at || null,
        ends_at || null,
        activeVal,
        req.user.id,
      ]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "admin.ad_created",
      entityType: "ad",
      entityId: ins.insertId,
      metadata: { advertiser_name: String(advertiser_name).trim(), title: String(title).trim() },
      ipAddress: req.ip,
    });

    const [rows] = await pool.execute("SELECT * FROM ads WHERE id = ? LIMIT 1", [ins.insertId]);
    return res.status(201).json({
      success: true,
      message: "Sponsored banner created.",
      ad: rows[0],
    });
  } catch (error) {
    console.error("Admin create ad error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create ad.",
    });
  }
};

export const adminUpdateAd = async (req, res) => {
  try {
    const adId = Number(req.params.id);
    if (!Number.isInteger(adId) || adId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid ad ID." });
    }

    const [rows] = await pool.execute("SELECT * FROM ads WHERE id = ? LIMIT 1", [adId]);
    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Ad not found." });
    }

    const current = rows[0];
    const {
      advertiser_name = current.advertiser_name,
      title = current.title,
      subtitle = current.subtitle,
      specialty = current.specialty,
      placement = current.placement,
      starts_at = current.starts_at,
      ends_at = current.ends_at,
      is_active,
    } = req.body || {};

    if (!VALID_PLACEMENTS.has(placement)) {
      return res.status(400).json({ success: false, message: "Invalid placement." });
    }

    const nextActive =
      is_active === undefined
        ? current.is_active
        : is_active === true || is_active === 1
        ? 1
        : 0;

    await pool.execute(
      `UPDATE ads
       SET advertiser_name = ?, title = ?, subtitle = ?, specialty = ?, placement = ?, starts_at = ?, ends_at = ?, is_active = ?
       WHERE id = ?`,
      [
        String(advertiser_name).trim(),
        String(title).trim(),
        subtitle ? String(subtitle).trim() : null,
        specialty ? String(specialty).trim() : null,
        placement,
        starts_at || null,
        ends_at || null,
        nextActive,
        adId,
      ]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "admin.ad_updated",
      entityType: "ad",
      entityId: adId,
      metadata: { is_active: Boolean(nextActive) },
      ipAddress: req.ip,
    });

    const [updated] = await pool.execute("SELECT * FROM ads WHERE id = ? LIMIT 1", [adId]);
    return res.status(200).json({
      success: true,
      message: "Sponsored banner updated.",
      ad: updated[0],
    });
  } catch (error) {
    console.error("Admin update ad error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update ad.",
    });
  }
};

export const adminDeleteAd = async (req, res) => {
  try {
    const adId = Number(req.params.id);
    if (!Number.isInteger(adId) || adId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid ad ID." });
    }

    const [result] = await pool.execute("DELETE FROM ads WHERE id = ?", [adId]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "Ad not found." });
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "admin.ad_deleted",
      entityType: "ad",
      entityId: adId,
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Sponsored banner deleted.",
    });
  } catch (error) {
    console.error("Admin delete ad error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete ad.",
    });
  }
};
