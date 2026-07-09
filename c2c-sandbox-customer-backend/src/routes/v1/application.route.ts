import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  getApplicationSummary,
  getMyApplicationSummary,
  getClientSummary,
  getAllClientSummaries,
  createApplicationSummary,
  recalculateSummary,
  recalculateClientSummary,
  resetSummary,
} from "../../controllers/v1/application-summary.controller";
import { getMyApplications } from "../../controllers/v1/application.controller";

const applicationRouterV1 = Router();

// Authentication required for all application routes
applicationRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// ============ CLIENT-SPECIFIC ENDPOINTS ============

// GET /v1/applications/my-applications - Get authenticated user's applications with pagination
applicationRouterV1.get("/my-applications", getMyApplications);

// GET /v1/applications/summary/my-stats - Get authenticated user's application statistics
applicationRouterV1.get("/summary/my-stats", getMyApplicationSummary);

// ============ ADMIN ENDPOINTS ============

// GET /v1/applications/summary - Get global statistics (all applications)
applicationRouterV1.get("/summary", getApplicationSummary);

// GET /v1/applications/summary/clients - Get all client summaries
applicationRouterV1.get("/summary/clients", getAllClientSummaries);

// GET /v1/applications/summary/client/:clientId - Get specific client's statistics
applicationRouterV1.get("/summary/client/:clientId", getClientSummary);

// POST /v1/applications/summary - Initialize summary
applicationRouterV1.post("/summary", createApplicationSummary);

// POST /v1/applications/summary/recalculate - Recalculate global statistics from database
applicationRouterV1.post("/summary/recalculate", recalculateSummary);

// POST /v1/applications/summary/client/:clientId/recalculate - Recalculate client statistics
applicationRouterV1.post("/summary/client/:clientId/recalculate", recalculateClientSummary);

// DELETE /v1/applications/summary - Reset all counts to zero
applicationRouterV1.delete("/summary", resetSummary);

export default applicationRouterV1;
