import { Router } from "express";
import { getLocationData } from "../../controllers/v1/user-account.controller";

const userAccountRouterV1 = Router();

/**
 * User Account Routes - Temdayo-Accountmodule-06052026
 * Public endpoint - no authentication required
 */

// GET /api/v1/user-account/location - Get location data from client IP
userAccountRouterV1.get("/location", getLocationData);

export default userAccountRouterV1;