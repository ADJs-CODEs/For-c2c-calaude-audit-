import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  getJobPreference,
  updateJobPreference,
  createOrUpdateJobPreference,
  getAllJobPreferences,
  getJobPreferenceHistory,
  deleteJobPreferenceHistory,
  duplicateJobPreferenceHistory,
} from "../../controllers/v1/job-preference.controller";

const jobPreferenceRouterV1 = Router();

// AUTH MIDDLEWARE
jobPreferenceRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// Protected routes
// Get history (must be before /:profileType to avoid route conflict)
jobPreferenceRouterV1.get("/history", getJobPreferenceHistory);

// Delete a single history record
jobPreferenceRouterV1.delete("/history/:historyId", deleteJobPreferenceHistory);

// Restore (duplicate) a history snapshot onto the active profile
jobPreferenceRouterV1.post("/history/:historyId/duplicate", duplicateJobPreferenceHistory);

// Get specific profile (primary or secondary)
jobPreferenceRouterV1.get("/:profileType", getJobPreference);

// Update specific profile (primary or secondary)
jobPreferenceRouterV1.patch("/:profileType", updateJobPreference);

// Create or update specific profile with full data (primary or secondary)
jobPreferenceRouterV1.post("/:profileType/full", createOrUpdateJobPreference);

// Get all profiles (primary and secondary)
jobPreferenceRouterV1.get("/", getAllJobPreferences);

export default jobPreferenceRouterV1;
