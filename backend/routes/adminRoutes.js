import express from "express";
import {
  addOrganizationFacility,
  createOrganization,
  getAdminOverview,
  getMatchingSettings,
  listAdminDonors,
  listAdminRequests,
  listAdminUsers,
  listOrganizations,
  moderateRequest,
  resetUserPassword,
  updateMatchingSettings,
  updateOrganizationStatus,
  updateUserStatus,
  verifyDonorProfile,
} from "../controllers/adminController.js";
import { requireAdmin, requireAuth } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(requireAuth, requireAdmin);

router.get("/ping", (req, res) => {
  res.json({
    success: true,
    message: "Admin access verified.",
    admin_id: req.user.id,
  });
});

router.get("/overview", getAdminOverview);
router.get("/users", listAdminUsers);
router.patch("/users/:id/status", updateUserStatus);
router.post("/users/:id/reset-password", resetUserPassword);
router.get("/organizations", listOrganizations);
router.post("/organizations", createOrganization);
router.patch("/organizations/:id/status", updateOrganizationStatus);
router.post("/organizations/:id/facilities", addOrganizationFacility);
router.get("/donors", listAdminDonors);
router.patch("/donors/:donorProfileId/verify", verifyDonorProfile);
router.get("/requests", listAdminRequests);
router.patch("/requests/:id/moderate", moderateRequest);
router.get("/matching-settings", getMatchingSettings);
router.patch("/matching-settings", updateMatchingSettings);

export default router;
