import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { ApplicationSummaryService } from "../../services/application-summary.service";
import ApiResponse from "../../utils/apiResponse";

/**
 * Get global application statistics summary (Admin)
 * @route GET /api/v1/applications/summary
 */
export const getApplicationSummary = catchAsyncError(
  async (req: Request, res: Response) => {
    const statistics = await ApplicationSummaryService.getStatistics();

    res.status(200).json(
      ApiResponse.success({
        data: statistics,
        message: "Global application statistics retrieved successfully",
      })
    );
  }
);

/**
 * Get client-specific application statistics
 * @route GET /api/v1/applications/summary/my-stats
 * @query period  last-24-hrs | last-week | last-month | six-months
 */
export const getMyApplicationSummary = catchAsyncError(
  async (req: Request, res: Response) => {
    const clientId = req.user?.id;

    if (!clientId) {
      return res.status(401).json(
        ApiResponse.error({
          message: "User not authenticated",
          statusCode: 401,
        })
      );
    }

    const period = req.query.period as string | undefined;
    const statistics = await ApplicationSummaryService.getClientStatistics(clientId, period);

    res.status(200).json(
      ApiResponse.success({
        data: statistics,
        message: "Your application statistics retrieved successfully",
      })
    );
  }
);

/**
 * Get specific client's application statistics (Admin)
 * @route GET /api/v1/applications/summary/client/:clientId
 * @query period  last-24-hrs | last-week | last-month | six-months
 */
export const getClientSummary = catchAsyncError(
  async (req: Request, res: Response) => {
    const { clientId } = req.params;

    if (!clientId) {
      return res.status(400).json(
        ApiResponse.error({
          message: "Client ID is required",
          statusCode: 400,
        })
      );
    }

    const period = req.query.period as string | undefined;
    const statistics = await ApplicationSummaryService.getClientStatistics(clientId, period);

    res.status(200).json(
      ApiResponse.success({
        data: statistics,
        message: "Client application statistics retrieved successfully",
      })
    );
  }
);

/**
 * Get all client summaries (Admin)
 * @route GET /api/v1/applications/summary/clients
 */
export const getAllClientSummaries = catchAsyncError(
  async (req: Request, res: Response) => {
    const summaries = await ApplicationSummaryService.getAllClientSummaries();

    res.status(200).json(
      ApiResponse.success({
        data: { summaries, count: summaries.length },
        message: "All client summaries retrieved successfully",
      })
    );
  }
);

/**
 * Create or reset application summary
 * @route POST /api/v1/applications/summary
 */
export const createApplicationSummary = catchAsyncError(
  async (req: Request, res: Response) => {
    const summary = await ApplicationSummaryService.getGlobalSummary();

    res.status(200).json(
      ApiResponse.success({
        data: summary,
        message: "Application summary initialized",
      })
    );
  }
);

/**
 * Recalculate all global statistics from database
 * @route POST /api/v1/applications/summary/recalculate
 */
export const recalculateSummary = catchAsyncError(
  async (req: Request, res: Response) => {
    const statistics = await ApplicationSummaryService.recalculateAll();

    res.status(200).json(
      ApiResponse.success({
        data: statistics,
        message: "Application statistics recalculated successfully",
      })
    );
  }
);

/**
 * Recalculate client-specific statistics
 * @route POST /api/v1/applications/summary/client/:clientId/recalculate
 */
export const recalculateClientSummary = catchAsyncError(
  async (req: Request, res: Response) => {
    const { clientId } = req.params;

    if (!clientId) {
      return res.status(400).json(
        ApiResponse.error({
          message: "Client ID is required",
          statusCode: 400,
        })
      );
    }

    const statistics = await ApplicationSummaryService.recalculateClientStatistics(clientId);

    res.status(200).json(
      ApiResponse.success({
        data: statistics,
        message: "Client statistics recalculated successfully",
      })
    );
  }
);

/**
 * Reset all counts to zero
 * @route DELETE /api/v1/applications/summary
 */
export const resetSummary = catchAsyncError(
  async (req: Request, res: Response) => {
    await ApplicationSummaryService.resetCounts();

    res.status(200).json(
      ApiResponse.success({
        message: "All counts reset to zero",
      })
    );
  }
);
