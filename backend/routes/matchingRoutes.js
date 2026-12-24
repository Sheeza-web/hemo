import express from "express";
import {
  getCompatibilityTable,
  getMatchedDonorsForRequest,
  rerunMatchingForRequest,
} from "../controllers/matchingController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(requireAuth);

router.get("/compatibility", getCompatibilityTable);
router.get("/requests/:id/donors", getMatchedDonorsForRequest);
router.post("/requests/:id/run", rerunMatchingForRequest);

export default router;
