import express from "express";
import {
  getMyDonationHistory,
  listDonors,
  updateMyDonorLocation,
} from "../controllers/donorController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(requireAuth);

router.get("/", listDonors);
router.patch("/me/location", updateMyDonorLocation);
router.get("/me/history", getMyDonationHistory);

export default router;
