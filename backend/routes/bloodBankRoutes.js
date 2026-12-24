import express from "express";
import {
  getInventory,
  updateInventory,
} from "../controllers/bloodBankController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(requireAuth);

router.get("/inventory", getInventory);
router.post("/inventory", updateInventory);

export default router;
