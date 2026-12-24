import express from "express";
import {
  adminAdReport,
  adminCreateAd,
  adminDeleteAd,
  adminListAds,
  adminUpdateAd,
  listActiveAds,
  recordAdClick,
  recordAdImpression,
} from "../controllers/adsController.js";
import { requireAdmin, requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", listActiveAds);
router.post("/:id/impression", recordAdImpression);
router.post("/:id/click", recordAdClick);

router.get("/admin", requireAuth, requireAdmin, adminListAds);
router.get("/admin/report", requireAuth, requireAdmin, adminAdReport);
router.post("/admin", requireAuth, requireAdmin, adminCreateAd);
router.patch("/admin/:id", requireAuth, requireAdmin, adminUpdateAd);
router.delete("/admin/:id", requireAuth, requireAdmin, adminDeleteAd);

export default router;
