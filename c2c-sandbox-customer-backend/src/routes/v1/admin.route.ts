import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  getCronHealth,
  getQueueStatus,
  getAuditLogs,
} from "../../controllers/v1/admin.controller";

const adminRouterV1 = Router();

// All admin routes require authentication + admin role check inside controller
adminRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// Cron job health
adminRouterV1.get("/cron-health", getCronHealth);

// Queue health
adminRouterV1.get("/queue-health", getQueueStatus);

// Audit logs
adminRouterV1.get("/audit-logs", getAuditLogs);

export default adminRouterV1;