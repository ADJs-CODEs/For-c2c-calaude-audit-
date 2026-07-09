import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  getMissingInfoRequest,
  updateMissingInfoRequest,
} from "../../controllers/v1/missing-info-request.controller";

const missingInfoRequestRouterV1 = Router();

missingInfoRequestRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// GET  /api/v1/missing-info-requests/:requestId
missingInfoRequestRouterV1.get("/:requestId", getMissingInfoRequest);

// PATCH /api/v1/missing-info-requests/:requestId
missingInfoRequestRouterV1.patch("/:requestId", updateMissingInfoRequest);

export default missingInfoRequestRouterV1;
