import { pool } from "../config/db.js";
import { recordAuditLog } from "../utils/auditLog.js";

const VALID_CAMPAIGN_STATUSES = new Set([
  "Planned",
  "Active",
  "Completed",
  "Cancelled",
]);

function getVerifiedNgoOrgIds(user) {
  return (user.organizations || [])
    .filter((o) => o.type === "ngo" && o.status === "verified")
    .map((o) => o.id);
}

export const listNgoCampaigns = async (req, res) => {
  try {
    const isAdmin = Boolean(req.user.is_admin);
    const orgIds = getVerifiedNgoOrgIds(req.user);

    if (!isAdmin && orgIds.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Verified NGO organization membership required.",
      });
    }

    const whereClause = isAdmin
      ? ""
      : `WHERE c.organization_id IN (${orgIds.map(() => "?").join(",")})`;
    const params = isAdmin ? [] : orgIds;

    const [campaigns] = await pool.execute(
      `SELECT
         c.id,
         c.organization_id,
         o.name AS organization_name,
         c.title,
         c.location_name,
         c.description,
         c.target_units,
         c.units_collected,
         c.starts_at,
         c.ends_at,
         c.status,
         c.created_at
       FROM campaigns c
       INNER JOIN organizations o ON o.id = c.organization_id
       ${whereClause}
       ORDER BY c.created_at DESC, c.id DESC`,
      params
    );

    const [[donorCountRow]] = await pool.execute(
      `SELECT COUNT(*) AS available_community_donors
       FROM donor_profiles dp
       INNER JOIN users u ON u.id = dp.user_id
       WHERE u.is_active = 1 AND dp.is_available = 1 AND dp.is_verified = 1`
    );

    const stats = {
      active_campaigns: campaigns.filter((c) => c.status === "Active").length,
      target_units: campaigns.reduce((s, c) => s + Number(c.target_units || 0), 0),
      units_collected: campaigns.reduce(
        (s, c) => s + Number(c.units_collected || 0),
        0
      ),
      available_community_donors: Number(
        donorCountRow?.available_community_donors || 0
      ),
    };

    return res.status(200).json({
      success: true,
      campaigns,
      stats,
    });
  } catch (error) {
    console.error("List NGO campaigns error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load NGO campaigns.",
    });
  }
};

export const createNgoCampaign = async (req, res) => {
  try {
    const isAdmin = Boolean(req.user.is_admin);
    const orgIds = getVerifiedNgoOrgIds(req.user);

    if (!isAdmin && orgIds.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Verified NGO organization membership required.",
      });
    }

    const {
      organization_id,
      title,
      campaign_name,
      location_name,
      description,
      target_units = 50,
      starts_at,
      ends_at,
    } = req.body || {};

    const resolvedTitle = String(title || campaign_name || "").trim();
    const resolvedLocation = String(location_name || "").trim();

    if (!resolvedTitle || !resolvedLocation) {
      return res.status(400).json({
        success: false,
        message: "Campaign title and location are required.",
      });
    }

    const targetUnitsNum = Number(target_units);
    if (!Number.isInteger(targetUnitsNum) || targetUnitsNum < 1 || targetUnitsNum > 5000) {
      return res.status(400).json({
        success: false,
        message: "Target units must be an integer between 1 and 5000.",
      });
    }

    let resolvedOrgId = organization_id ? Number(organization_id) : orgIds[0];
    if (!resolvedOrgId && isAdmin) {
      const [ngoOrgs] = await pool.execute(
        "SELECT id FROM organizations WHERE type = 'ngo' AND status = 'verified' LIMIT 1"
      );
      resolvedOrgId = ngoOrgs[0]?.id;
    }

    if (!resolvedOrgId || (!isAdmin && !orgIds.includes(resolvedOrgId))) {
      return res.status(403).json({
        success: false,
        message: "You do not have verified NGO access for this organization.",
      });
    }

    const [ins] = await pool.execute(
      `INSERT INTO campaigns
       (organization_id, title, location_name, description, target_units, units_collected, starts_at, ends_at, status, created_by)
       VALUES (?, ?, ?, ?, ?, 0, COALESCE(?, CURDATE()), ?, 'Active', ?)`,
      [
        resolvedOrgId,
        resolvedTitle,
        resolvedLocation,
        description ? String(description).trim() : null,
        targetUnitsNum,
        starts_at || null,
        ends_at || null,
        req.user.id,
      ]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "ngo.campaign_created",
      entityType: "campaign",
      entityId: ins.insertId,
      metadata: {
        organization_id: resolvedOrgId,
        title: resolvedTitle,
        target_units: targetUnitsNum,
      },
      ipAddress: req.ip,
    });

    const [rows] = await pool.execute(
      `SELECT c.*, o.name AS organization_name
       FROM campaigns c
       INNER JOIN organizations o ON o.id = c.organization_id
       WHERE c.id = ? LIMIT 1`,
      [ins.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Awareness campaign launched.",
      campaign: rows[0],
    });
  } catch (error) {
    console.error("Create NGO campaign error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create campaign.",
    });
  }
};

export const updateNgoCampaign = async (req, res) => {
  try {
    const campaignId = Number(req.params.id);
    if (!Number.isInteger(campaignId) || campaignId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid campaign ID.",
      });
    }

    const [rows] = await pool.execute(
      "SELECT id, organization_id, status, units_collected FROM campaigns WHERE id = ? LIMIT 1",
      [campaignId]
    );
    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Campaign not found.",
      });
    }

    const campaign = rows[0];
    const isAdmin = Boolean(req.user.is_admin);
    const orgIds = getVerifiedNgoOrgIds(req.user);

    if (!isAdmin && !orgIds.includes(campaign.organization_id)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to update this campaign.",
      });
    }

    const { status, units_collected } = req.body || {};
    const nextStatus = status ?? campaign.status;
    if (!VALID_CAMPAIGN_STATUSES.has(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: "Status must be Planned, Active, Completed, or Cancelled.",
      });
    }

    const nextUnits =
      units_collected !== undefined
        ? Number(units_collected)
        : Number(campaign.units_collected);
    if (!Number.isInteger(nextUnits) || nextUnits < 0) {
      return res.status(400).json({
        success: false,
        message: "units_collected must be a non-negative integer.",
      });
    }

    await pool.execute(
      "UPDATE campaigns SET status = ?, units_collected = ? WHERE id = ?",
      [nextStatus, nextUnits, campaignId]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "ngo.campaign_updated",
      entityType: "campaign",
      entityId: campaignId,
      metadata: { status: nextStatus, units_collected: nextUnits },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Campaign updated.",
    });
  } catch (error) {
    console.error("Update NGO campaign error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update campaign.",
    });
  }
};
