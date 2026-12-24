import { pool } from "../config/db.js";
import { createNotification } from "../utils/notify.js";
import { recordAuditLog } from "../utils/auditLog.js";

export const listMyNotifications = async (req, res) => {
  try {
    const [notifications] = await pool.execute(
      `SELECT id, user_id, request_id, type, title, message, channel, is_read,
              delivery_status, emitted_at, delivery_error, read_at, created_at
       FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [req.user.id]
    );

    let matches = [];
    if (req.user.has_donor_profile) {
      // Auto-mark any Pending donor_requests whose blood_request is no longer Active as Expired
      await pool.execute(
        `UPDATE donor_requests dr
         INNER JOIN blood_requests br ON br.id = dr.request_id
         SET dr.response = 'Expired'
         WHERE dr.donor_profile_id = ?
           AND dr.response = 'Pending'
           AND (br.status <> 'Active' OR (br.expires_at IS NOT NULL AND br.expires_at <= NOW()))`,
        [req.user.donor_profile.id]
      );

      const [matchRows] = await pool.execute(
        `SELECT
           dr.id AS donor_request_id,
           dr.request_id,
           dr.distance_km,
           dr.response,
           dr.donation_status,
           dr.responded_at,
           dr.confirmed_at,
           br.request_code,
           br.blood_group,
           br.units_needed,
           br.urgency,
           br.status AS request_status,
           br.verification_status,
           COALESCE(f.name, br.area_name) AS location_label,
           u.name AS patient_name
         FROM donor_requests dr
         INNER JOIN blood_requests br ON br.id = dr.request_id
         INNER JOIN users u ON u.id = br.patient_user_id
         LEFT JOIN facilities f ON f.id = br.facility_id
         WHERE dr.donor_profile_id = ?
         ORDER BY dr.created_at DESC, dr.id DESC
         LIMIT 30`,
        [req.user.donor_profile.id]
      );
      matches = matchRows;
    }

    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return res.status(200).json({
      success: true,
      unread_count: unreadCount,
      notifications,
      matches,
    });
  } catch (error) {
    console.error("List notifications error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load notifications.",
    });
  }
};

export const markNotificationRead = async (req, res) => {
  try {
    const notifId = Number(req.params.id);
    if (!Number.isInteger(notifId) || notifId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid notification ID.",
      });
    }

    const [result] = await pool.execute(
      `UPDATE notifications
       SET is_read = 1, delivery_status = 'read', read_at = COALESCE(read_at, NOW())
       WHERE id = ? AND user_id = ?`,
      [notifId, req.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Notification not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Notification marked as read.",
    });
  } catch (error) {
    console.error("Mark notification read error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to mark notification as read.",
    });
  }
};

export const markAllNotificationsRead = async (req, res) => {
  try {
    await pool.execute(
      `UPDATE notifications
       SET is_read = 1, delivery_status = 'read', read_at = COALESCE(read_at, NOW())
       WHERE user_id = ? AND is_read = 0`,
      [req.user.id]
    );

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read.",
    });
  } catch (error) {
    console.error("Mark all read error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to mark notifications as read.",
    });
  }
};

export const respondToMatch = async (req, res) => {
  try {
    if (!req.user.has_donor_profile) {
      return res.status(403).json({
        success: false,
        message: "Donor profile required to respond to blood request matches.",
      });
    }

    const donorRequestId = Number(req.params.donorRequestId);
    const { response } = req.body || {};

    if (!Number.isInteger(donorRequestId) || donorRequestId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid match ID.",
      });
    }

    if (response !== "Accepted" && response !== "Declined") {
      return res.status(400).json({
        success: false,
        message: "Response must be 'Accepted' or 'Declined'.",
      });
    }

    const [rows] = await pool.execute(
      `SELECT
         dr.id,
         dr.request_id,
         dr.donor_profile_id,
         dr.response AS current_response,
         dr.donation_status,
         br.request_code,
         br.patient_user_id,
         br.blood_group,
         br.status AS request_status,
         br.expires_at
       FROM donor_requests dr
       INNER JOIN blood_requests br ON br.id = dr.request_id
       WHERE dr.id = ?
       LIMIT 1`,
      [donorRequestId]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Match invitation not found.",
      });
    }

    const match = rows[0];
    if (match.donor_profile_id !== req.user.donor_profile.id) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to respond to this match invitation.",
      });
    }

    const isExpiredByTime =
      match.expires_at && new Date(match.expires_at).getTime() <= Date.now();
    if (match.request_status !== "Active" || isExpiredByTime) {
      if (match.current_response === "Pending") {
        await pool.execute(
          "UPDATE donor_requests SET response = 'Expired' WHERE id = ?",
          [donorRequestId]
        );
      }
      return res.status(409).json({
        success: false,
        code: "REQUEST_INACTIVE",
        message: `This blood request is no longer active (${match.request_status}).`,
      });
    }

    if (match.current_response !== "Pending") {
      return res.status(409).json({
        success: false,
        code: "ALREADY_RESPONDED",
        message: `You have already responded (${match.current_response}) to this request.`,
      });
    }

    const nextDonationStatus = response === "Accepted" ? "Scheduled" : "None";

    await pool.execute(
      `UPDATE donor_requests
       SET response = ?, donation_status = ?, responded_at = NOW()
       WHERE id = ?`,
      [response, nextDonationStatus, donorRequestId]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action:
        response === "Accepted" ? "match.accepted" : "match.declined",
      entityType: "donor_request",
      entityId: donorRequestId,
      metadata: {
        request_id: match.request_id,
        request_code: match.request_code,
        donation_status: nextDonationStatus,
      },
      ipAddress: req.ip,
    });

    if (response === "Accepted") {
      await createNotification({
        userId: match.patient_user_id,
        requestId: match.request_id,
        type: "donor_accepted",
        title: "Donor Accepted Your Request",
        message: `${req.user.name} (${req.user.donor_profile.blood_group}) accepted coordination for ${match.request_code}. Final screening is required at the facility.`,
        io: req.app.locals.io || null,
      });
    }

    return res.status(200).json({
      success: true,
      message:
        response === "Accepted"
          ? "Accepted for coordination. Donation is scheduled pending facility screening."
          : "Match invitation declined.",
      match: {
        donor_request_id: donorRequestId,
        request_id: match.request_id,
        response,
        donation_status: nextDonationStatus,
      },
    });
  } catch (error) {
    console.error("Respond to match error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to respond to match invitation.",
    });
  }
};

export const confirmDonation = async (req, res) => {
  try {
    const donorRequestId = Number(req.params.donorRequestId);
    if (!Number.isInteger(donorRequestId) || donorRequestId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid match ID.",
      });
    }

    const [rows] = await pool.execute(
      `SELECT
         dr.id,
         dr.request_id,
         dr.donor_profile_id,
         dr.response,
         dr.donation_status,
         dp.user_id AS donor_user_id,
         br.request_code,
         br.patient_user_id,
         br.organization_id
       FROM donor_requests dr
       INNER JOIN donor_profiles dp ON dp.id = dr.donor_profile_id
       INNER JOIN blood_requests br ON br.id = dr.request_id
       WHERE dr.id = ?
       LIMIT 1`,
      [donorRequestId]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Match record not found.",
      });
    }

    const match = rows[0];
    const isOwner = match.patient_user_id === req.user.id;
    const isOrgMember = (req.user.organizations || []).some(
      (o) => o.status === "verified" && o.id === match.organization_id
    );

    if (!isOwner && !isOrgMember && !req.user.is_admin) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to confirm this donation.",
      });
    }

    if (match.response !== "Accepted") {
      return res.status(409).json({
        success: false,
        message: "Only an accepted match can be confirmed as a completed donation.",
      });
    }

    await pool.execute(
      `UPDATE donor_requests
       SET donation_status = 'Confirmed', confirmed_at = NOW(), confirmed_by = ?
       WHERE id = ?`,
      [req.user.id, donorRequestId]
    );

    await pool.execute(
      `UPDATE donor_profiles
       SET last_donated_at = CURDATE()
       WHERE id = ?`,
      [match.donor_profile_id]
    );

    await recordAuditLog({
      actorUserId: req.user.id,
      action: "donation.confirmed",
      entityType: "donor_request",
      entityId: donorRequestId,
      metadata: {
        request_id: match.request_id,
        request_code: match.request_code,
      },
      ipAddress: req.ip,
    });

    await createNotification({
      userId: match.donor_user_id,
      requestId: match.request_id,
      type: "donation_confirmed",
      title: "Donation Confirmed",
      message: `Thank you! Your blood donation for ${match.request_code} has been confirmed.`,
      io: req.app.locals.io || null,
    });

    return res.status(200).json({
      success: true,
      message: "Donation confirmed.",
      match: {
        donor_request_id: donorRequestId,
        response: "Accepted",
        donation_status: "Confirmed",
      },
    });
  } catch (error) {
    console.error("Confirm donation error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to confirm donation.",
    });
  }
};
