import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
// import ErrorHandler from "../../utils/errorHandler";
import ApiResponse from "../../utils/apiResponse";
import { getServiceLogger } from "../../utils/createLogger";
import { getCronJobStatus, getQueueHealth, getRecentAuditLogs } from "../../services/health.service";

const logger = getServiceLogger("admin-controller");

/**
 * Get cron job health status
 * @route GET /api/v1/admin/cron-health
 */
export const getCronHealth = catchAsyncError(
  async (req: Request, res: Response) => {
    // if (req.user?.role !== "admin") {
    //   throw new ErrorHandler("Admin access required", 403);
    // }

    const status = getCronJobStatus();

    res.status(200).json(
      ApiResponse.success({
        data: {
          cronJobs: status,
          total: Object.keys(status).length,
        },
        message: "Cron job health retrieved",
      })
    );
    logger.info(`[GetCronHealth] Admin ${req.user.id} retrieved cron health`);
  }
);

/**
 * Get queue health status
 * @route GET /api/v1/admin/queue-health
 */
export const getQueueStatus = catchAsyncError(
  async (req: Request, res: Response) => {
    // if (req.user?.role !== "admin") {
    //   throw new ErrorHandler("Admin access required", 403);
    // }

    const health = await getQueueHealth();

    res.status(200).json(
      ApiResponse.success({
        data: health,
        message: "Queue health retrieved",
      })
    );
    logger.info(`[GetQueueStatus] Admin ${req.user.id} retrieved queue health`);
  }
);

/**
 * Get audit logs
 * @route GET /api/v1/admin/audit-logs
 */
export const getAuditLogs = catchAsyncError(
  async (req: Request, res: Response) => {
    // if (req.user?.role !== "admin") {
    //   throw new ErrorHandler("Admin access required", 403);
    // }

    const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
    const action = req.query.action as string | undefined;

    const logs = await getRecentAuditLogs(limit, action);

    res.status(200).json(
      ApiResponse.success({
        data: {
          logs,
          total: logs.length,
        },
        message: "Audit logs retrieved",
      })
    );
    logger.info(`[GetAuditLogs] Admin ${req.user.id} retrieved ${logs.length} audit logs`);
  }
);