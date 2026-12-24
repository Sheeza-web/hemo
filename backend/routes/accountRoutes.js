import express from "express";
import {
  activateDonorProfile,
  getProfile,
  switchMode,
  updateDonorAvailability,
  updatePreferredLanguage,
} from "../controllers/accountController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(requireAuth);

router.get("/profile", getProfile);
router.patch("/mode", switchMode);
router.patch("/language", updatePreferredLanguage);
router.post("/donor-profile", activateDonorProfile);
router.patch("/donor-availability", updateDonorAvailability);

export default router;
