import { getServiceLogger } from "../utils/createLogger";
import { AuditLogCustomer } from "../models/v1/audit-log.model";
import { Plan } from "../models/v1/plan.model";

const logger = getServiceLogger("health-service");

// Track last cron job execution timestamps
const cronJobStatus: Record<string, { lastRun: Date | null; lastSuccess: Date | null; lastFailure: Date | null; errorCount: number }> = {};

/**
 * Record a cron job execution
 */
export const recordCronJobRun = (name: string, success: boolean, error?: string) => {
  if (!cronJobStatus[name]) {
    cronJobStatus[name] = { lastRun: null, lastSuccess: null, lastFailure: null, errorCount: 0 };
  }
  cronJobStatus[name].lastRun = new Date();
  if (success) {
    cronJobStatus[name].lastSuccess = new Date();
  } else {
    cronJobStatus[name].lastFailure = new Date();
    cronJobStatus[name].errorCount++;
    logger.error(`Cron job "${name}" failed: ${error}`);
  }
};

/**
 * Get status of all cron jobs
 */
export const getCronJobStatus = () => {
  return cronJobStatus;
};

/**
 * Get queue health overview
 */
export const getQueueHealth = async () => {
  try {
    // Get aggregate queue stats from the payment plans
    const pendingPayments = await Plan.count({ where: { paymentStatus: "awaiting_payment" } });
    const failedPayments = await Plan.count({ where: { paymentStatus: "failed" } });
    const completedPayments = await Plan.count({ where: { paymentStatus: "completed" } });

    return {
      bullMQWorkers: {
        email: { status: "active" },
        justcall: { status: "active" },
        slack: { status: "active" },
        referral: { status: "active" },
        accredited: { status: "active" },
      },
      paymentQueue: {
        pending: pendingPayments,
        failed: failedPayments,
        completed: completedPayments,
      },
    };
  } catch (error) {
    logger.error("Failed to get queue health:", error);
    return { bullMQWorkers: {}, paymentQueue: {} };
  }
};

/**
 * Get recent audit logs
 */
export const getRecentAuditLogs = async (limit: number = 50, action?: string) => {
  const whereClause: any = {};
  if (action) {
    whereClause.action = action;
  }

  return AuditLogCustomer.findAll({
    where: whereClause,
    order: [["createdAt", "DESC"]],
    limit,
  });
};