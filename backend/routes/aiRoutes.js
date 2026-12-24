import express from "express";
import {
  askFaqAssistant,
  classifyRequestText,
  listFaqs,
} from "../controllers/aiController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(requireAuth);

router.get("/faqs", listFaqs);
router.post("/faq", askFaqAssistant);
router.post("/classify-request", classifyRequestText);

export default router;
