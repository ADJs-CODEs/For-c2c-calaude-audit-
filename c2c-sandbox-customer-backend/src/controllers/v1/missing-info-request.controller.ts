import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import {
  handleGetMissingInfoRequest,
  handleUpdateMissingInfoRequest,
} from "../../services/missing-info-request.service";

const logger = getServiceLogger("missing-info-request-controller");

/**
 * GET /api/v1/missing-info-requests/:requestId
 * Fetch a single missing info request for the authenticated user.
 */
export const getMissingInfoRequest = catchAsyncError(
  async (req: Request, res: Response) => {
    const { requestId } = req.params;
    const userId = req.user.id;

    const data = await handleGetMissingInfoRequest(requestId, userId);

    res.apiSuccess(data, "Missing info request retrieved successfully", 200);

    logger.info(`Missing info request ${requestId} served for user: ${userId}`);
  },
);

/**
 * PATCH /api/v1/missing-info-requests/:requestId
 * Submit the missing value — updates the profile field and fires notifications.
 */
export const updateMissingInfoRequest = catchAsyncError(
  async (req: Request, res: Response) => {
    const { requestId } = req.params;
    const { value } = req.body;
    const userId = req.user.id;

    await handleUpdateMissingInfoRequest(requestId, userId, value);

    res.apiSuccess(null, "Profile updated successfully", 200);

    logger.info(
      `Missing info request ${requestId} fulfilled for user: ${userId}`,
    );
  },
);
