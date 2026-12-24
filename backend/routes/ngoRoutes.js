import express from "express";
import {
  createNgoCampaign,
  listNgoCampaigns,
  updateNgoCampaign,
} from "../controllers/ngoController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(requireAuth);

router.get("/campaigns", listNgoCampaigns);
router.post("/campaigns", createNgoCampaign);
router.patch("/campaigns/:id", updateNgoCampaign);

export default router;
