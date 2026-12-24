import express from "express";
import {
  confirmHospitalRequest,
  getHospitalReports,
  getHospitalRequestMatches,
  getHospitalRequests,
} from "../controllers/hospitalController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(requireAuth);

router.get("/requests", getHospitalRequests);
router.get("/requests/:id/matches", getHospitalRequestMatches);
router.patch("/requests/:id/confirm", confirmHospitalRequest);
router.get("/reports", getHospitalReports);

export default router;
