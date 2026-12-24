import express from "express";
import {
  confirmDonation,
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  respondToMatch,
} from "../controllers/notificationController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(requireAuth);

router.get("/", listMyNotifications);
router.patch("/read-all", markAllNotificationsRead);
router.patch("/:id/read", markNotificationRead);
router.patch("/matches/:donorRequestId/respond", respondToMatch);
router.patch("/matches/:donorRequestId/confirm", confirmDonation);

export default router;
