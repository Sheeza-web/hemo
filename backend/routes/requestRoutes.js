import express from "express";
import {
  createRequest,
  getRequestById,
  listFacilities,
  listRequests,
  updateRequestStatus,
} from "../controllers/requestController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(requireAuth);

router.get("/facilities", listFacilities);
router.get("/", listRequests);
router.post("/", createRequest);
router.get("/:id", getRequestById);
router.patch("/:id/status", updateRequestStatus);

export default router;
