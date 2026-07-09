import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import { handleGetMyApplications } from "../../services/application.service";

const logger = getServiceLogger("application-controller");

/**
 * Get all applications for the authenticated user with pagination and filters
 * GET /api/v1/applications/my-applications
 * Query params: page, limit, status, category, aggregator
 */
export const getMyApplications = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const status = (req.query.status as string) || "";
    const category = (req.query.category as string) || "All";
    const aggregator = (req.query.aggregator as string) || "";

    // Pagination removed: always fetch all of the user's applications.
    const { applications, totalCount, page, limit, totalPages } =
      await handleGetMyApplications(user.id, {
        status,
        category,
        aggregator,
      });

    res.apiSuccess(
      { applications, totalCount, page, limit, totalPages },
      "Applications retrieved successfully",
      200,
    );

    logger.info(
      `Retrieved all ${totalCount} applications for user: ${user.id}`,
    );
  },
);
