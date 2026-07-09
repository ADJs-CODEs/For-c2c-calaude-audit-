import { Op } from "sequelize";
import { ApplicationSummary } from "../models/v1/customer-summary.model";
import { Application } from "../models/v1/application.model";
import { InterviewPrepQuestionAnswer } from "../models/v1/interview-prep.model";
import { Session } from "../models/v1/session.model";
import { ApplicationFilters, ApplicationStatistics } from "../types/application.types";
import { getServiceLogger } from "../utils/createLogger";
import { getSequelize } from "../utils/sequelize";
import { Referrer } from "../models/v1/referrer.model";
import { User } from "../models/v1/user.model";
import { Partner } from "../models/v1/partner.model";
import { SessionStatus, SessionType } from "../utils/enum";

const logger = getServiceLogger("application-summary-service");
const sequelize = getSequelize();

/**
 * Summary types for different aggregation levels
 */
export enum SummaryType {
  GLOBAL = "global",       // Admin - all applications across all clients
  DAILY = "daily",         // Daily summaries
  HOURLY = "hourly",       // Hourly summaries
  BY_CLIENT = "by_client", // Per-client summaries (clientId field used)
  BY_BOT = "by_bot",       // Per-bot summaries
  BY_COUNTRY = "by_country", // Per-country summaries
}

/**
 * Application Summary Service
 * 
 * Handles pre-calculated counts for applications to avoid expensive COUNT queries
 * on millions of records.
 */
export class ApplicationSummaryService {
  /**
   * Get or create global summary
   */
  static async getGlobalSummary(): Promise<ApplicationSummary> {
    let summary = await ApplicationSummary.findOne({
      where: { summaryType: SummaryType.GLOBAL },
    });

    if (!summary) {
      summary = await ApplicationSummary.create({
        summaryType: SummaryType.GLOBAL,
        totalApplications: 0,
        successCount: 0,
        failedCount: 0,
        pendingCount: 0,
        countBySource: {},
        countByMode: {},
        countByCountry: {},
        countByStatus: {},
        countByBot: {},
        lastCalculatedAt: new Date(),
      });
      logger.info("[GetGlobalSummary] Created new global summary");
    }

    return summary;
  }

  /**
   * Get statistics (from pre-calculated summary)
   */
  static async getStatistics(): Promise<ApplicationStatistics> {
    const summary = await this.getGlobalSummary();

    const totalApplications = Number(summary.totalApplications) || 0;
    const successCount = Number(summary.successCount) || 0;
    const failedCount = Number(summary.failedCount) || 0;
    const pendingCount = Number(summary.pendingCount) || 0;

    return {
      totalApplications,
      successCount,
      failedCount,
      pendingCount,
      successRate: totalApplications > 0 ? (successCount / totalApplications) * 100 : 0,
      failureRate: totalApplications > 0 ? (failedCount / totalApplications) * 100 : 0,
      countBySource: summary.countBySource || {},
      countByMode: summary.countByMode || {},
      countByCountry: summary.countByCountry || {},
      countByStatus: summary.countByStatus || {},
      lastCalculatedAt: summary.lastCalculatedAt || null,
    };
  }

  /**
   * Increment total applications count
   */
  static async incrementTotal(count: number = 1): Promise<void> {
    const summary = await this.getGlobalSummary();
    await summary.increment("totalApplications", { by: count });
    await summary.update({ lastCalculatedAt: new Date() });
    logger.info(`[IncrementTotal] Incremented total applications by ${count}`);
  }

  /**
   * Increment success count
   */
  static async incrementSuccess(count: number = 1): Promise<void> {
    const summary = await this.getGlobalSummary();
    await summary.increment("successCount", { by: count });
    await summary.update({ lastCalculatedAt: new Date() });
    logger.info(`[IncrementSuccess] Incremented success count by ${count}`);
  }

  /**
   * Increment failed count
   */
  static async incrementFailed(count: number = 1): Promise<void> {
    const summary = await this.getGlobalSummary();
    await summary.increment("failedCount", { by: count });
    await summary.update({ lastCalculatedAt: new Date() });
    logger.info(`[IncrementFailed] Incremented failed count by ${count}`);
  }

  /**
   * Increment pending count
   */
  static async incrementPending(count: number = 1): Promise<void> {
    const summary = await this.getGlobalSummary();
    await summary.increment("pendingCount", { by: count });
    await summary.update({ lastCalculatedAt: new Date() });
    logger.info(`[IncrementPending] Incremented pending count by ${count}`);
  }

  /**
   * Decrement pending count (when application is processed)
   */
  static async decrementPending(count: number = 1): Promise<void> {
    const summary = await this.getGlobalSummary();
    const currentPending = Number(summary.pendingCount) || 0;
    const newPending = Math.max(0, currentPending - count);
    await summary.update({ pendingCount: newPending, lastCalculatedAt: new Date() });
    logger.info(`[DecrementPending] Decremented pending count by ${count}`);
  }

  /**
   * Record a new application - increment all relevant counters
   */
  static async recordNewApplication(data: {
    source?: string;
    mode?: string;
    country?: string;
    clientId?: number;
  }): Promise<void> {
    const summary = await this.getGlobalSummary();

    // Increment total
    await summary.increment("totalApplications");

    // Increment pending
    await summary.increment("pendingCount");

    // Update countBySource
    if (data.source) {
      const countBySource = { ...summary.countBySource } as Record<string, number>;
      countBySource[data.source] = (countBySource[data.source] || 0) + 1;
      await summary.update({ countBySource });
    }

    // Update countByMode
    if (data.mode) {
      const countByMode = { ...summary.countByMode } as Record<string, number>;
      countByMode[data.mode] = (countByMode[data.mode] || 0) + 1;
      await summary.update({ countByMode });
    }

    // Update countByCountry
    if (data.country) {
      const countByCountry = { ...summary.countByCountry } as Record<string, number>;
      countByCountry[data.country] = (countByCountry[data.country] || 0) + 1;
      await summary.update({ countByCountry });
    }

    await summary.update({ lastCalculatedAt: new Date() });
    logger.info(`[RecordNewApplication] Recorded new application`);
  }

  /**
   * Record application status change
   */
  static async recordStatusChange(
    oldStatus: string | null,
    newStatus: string
  ): Promise<void> {
    const summary = await this.getGlobalSummary();

    // Update countByStatus
    const countByStatus = { ...summary.countByStatus } as Record<string, number>;

    // Decrement old status count
    if (oldStatus && countByStatus[oldStatus]) {
      countByStatus[oldStatus] = Math.max(0, countByStatus[oldStatus] - 1);
    }

    // Increment new status count
    countByStatus[newStatus] = (countByStatus[newStatus] || 0) + 1;

    // Update success/failed/pending counts based on status
    const successStatuses = ["success", "completed", "accepted", "submitted"];
    const failedStatuses = ["failed", "rejected", "error"];
    const pendingStatuses = ["pending", "processing", "in_progress"];

    if (successStatuses.includes(newStatus.toLowerCase())) {
      await summary.increment("successCount");
      await summary.decrement("pendingCount");
    } else if (failedStatuses.includes(newStatus.toLowerCase())) {
      await summary.increment("failedCount");
      await summary.decrement("pendingCount");
    }

    await summary.update({ countByStatus, lastCalculatedAt: new Date() });
    logger.info(`[RecordStatusChange] Status changed from ${oldStatus} to ${newStatus}`);
  }

  /**
   * Recalculate all statistics from scratch (expensive operation - use sparingly)
   */
  static async recalculateAll(): Promise<ApplicationStatistics> {
    logger.info("[RecalculateAll] Starting full recalculation...");

    // Get actual counts from database
    const [
      totalApplications,
      successCount,
      failedCount,
      pendingCount,
      countBySource,
      countByMode,
      countByCountry,
      countByStatus,
      countByBot,
    ] = await Promise.all([
      // Total count
      Application.count(),
      
      // Success count (assuming status contains 'success', 'completed', 'submitted')
      Application.count({
        where: {
          Status: {
            [Op.iLike]: "%success%",
          },
        },
      }),
      
      // Failed count
      Application.count({
        where: {
          Status: {
            [Op.iLike]: "%fail%",
          },
        },
      }),
      
      // Pending count
      Application.count({
        where: {
          Status: {
            [Op.iLike]: "%pending%",
          },
        },
      }),
      
      // Count by source
      Application.findAll({
        attributes: [
          "Application_Source",
          [sequelize.fn("COUNT", sequelize.col("id")), "count"],
        ],
        group: ["Application_Source"],
        raw: true,
      }).then((results: any[]) => {
        const counts: Record<string, number> = {};
        results.forEach((r) => {
          counts[r.Application_Source || "Unknown"] = Number(r.count);
        });
        return counts;
      }),
      
      // Count by mode
      Application.findAll({
        attributes: [
          "Application_Mode",
          [sequelize.fn("COUNT", sequelize.col("id")), "count"],
        ],
        group: ["Application_Mode"],
        raw: true,
      }).then((results: any[]) => {
        const counts: Record<string, number> = {};
        results.forEach((r) => {
          counts[r.Application_Mode || "Unknown"] = Number(r.count);
        });
        return counts;
      }),
      
      // Count by country
      Application.findAll({
        attributes: ["Country", [sequelize.fn("COUNT", sequelize.col("id")), "count"]],
        group: ["Country"],
        raw: true,
      }).then((results: any[]) => {
        const counts: Record<string, number> = {};
        results.forEach((r) => {
          counts[r.Country || "Unknown"] = Number(r.count);
        });
        return counts;
      }),
      
      // Count by status
      Application.findAll({
        attributes: ["Status", [sequelize.fn("COUNT", sequelize.col("id")), "count"]],
        group: ["Status"],
        raw: true,
      }).then((results: any[]) => {
        const counts: Record<string, number> = {};
        results.forEach((r) => {
          counts[r.Status || "Unknown"] = Number(r.count);
        });
        return counts;
      }),
      
      // Count by bot
      Application.findAll({
        attributes: [
          "bot_responsible",
          [sequelize.fn("COUNT", sequelize.col("id")), "count"],
        ],
        group: ["bot_responsible"],
        raw: true,
      }).then((results: any[]) => {
        const counts: Record<string, number> = {};
        results.forEach((r) => {
          counts[r.bot_responsible || "Unknown"] = Number(r.count);
        });
        return counts;
      }),
    ]);

    // Update summary
    const summary = await this.getGlobalSummary();
    await summary.update({
      totalApplications,
      successCount,
      failedCount,
      pendingCount,
      countBySource,
      countByMode,
      countByCountry,
      countByStatus,
      countByBot,
      lastCalculatedAt: new Date(),
    });

    logger.info(`[RecalculateAll] Recalculation complete. Total: ${totalApplications}`);

    return this.getStatistics();
  }

  /**
   * Get daily summary for a specific date
   */
  static async getDailySummary(date: string): Promise<ApplicationSummary | null> {
    return ApplicationSummary.findOne({
      where: {
        summaryType: SummaryType.DAILY,
        referenceKey: date,
      },
    });
  }

  /**
   * Create or update daily summary
   */
  static async updateDailySummary(date: string): Promise<ApplicationSummary> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    const [
      totalApplications,
      successCount,
      failedCount,
      pendingCount,
    ] = await Promise.all([
      Application.count({
        where: { createdAt: { [Op.between]: [startOfDay, endOfDay] } },
      }),
      Application.count({
        where: {
          createdAt: { [Op.between]: [startOfDay, endOfDay] },
          Status: { [Op.iLike]: "%success%" },
        },
      }),
      Application.count({
        where: {
          createdAt: { [Op.between]: [startOfDay, endOfDay] },
          Status: { [Op.iLike]: "%fail%" },
        },
      }),
      Application.count({
        where: {
          createdAt: { [Op.between]: [startOfDay, endOfDay] },
          Status: { [Op.iLike]: "%pending%" },
        },
      }),
    ]);

    const [summary, created] = await ApplicationSummary.findOrCreate({
      where: {
        summaryType: SummaryType.DAILY,
        referenceKey: date,
      },
      defaults: {
        totalApplications,
        successCount,
        failedCount,
        pendingCount,
        lastCalculatedAt: new Date(),
      },
    });

    if (!created) {
      await summary.update({
        totalApplications,
        successCount,
        failedCount,
        pendingCount,
        lastCalculatedAt: new Date(),
      });
    }

    return summary;
  }

  /**
   * Get or create client-specific summary
   */
  static async getOrCreateClientSummary(clientId: string): Promise<ApplicationSummary> {
    // Validate clientId is a valid string
    if (!clientId || typeof clientId !== 'string') {
      logger.warn(`[GetOrCreateClientSummary] Invalid clientId: ${clientId}`);
      throw new Error("Invalid clientId: must be a valid string");
    }

    let summary = await ApplicationSummary.findOne({
      where: {
        summaryType: SummaryType.BY_CLIENT,
        clientId,
      },
    });

    if (!summary) {
      summary = await ApplicationSummary.create({
        summaryType: SummaryType.BY_CLIENT,
        clientId,
        totalApplications: 0,
        successCount: 0,
        failedCount: 0,
        pendingCount: 0,
        countBySource: {},
        countByMode: {},
        countByCountry: {},
        countByStatus: {},
        countByBot: {},
        lastCalculatedAt: new Date(),
      });
      logger.info(`[GetOrCreateClientSummary] Created new summary for client ${clientId}`);
    }

    return summary;
  }

  /**
   * Convert a period string to a start Date for filtering
   */
  private static getPeriodStartDate(period?: string): Date | null {
    if (!period) return null;
    const now = new Date();
    switch (period) {
      case "last-24-hrs": return new Date(now.getTime() - 24 * 60 * 60 * 1000);
      case "last-week":   return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      case "last-month":  return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      case "six-months":  return new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
      default:            return null;
    }
  }

  /**
   * Get the count of users referred by a client
   * Counts users who have this client's email stored in the referrers table
   */
  static async getReferredClientsCount(clientId: string, startDate?: Date): Promise<number> {
    try {
      const user = await User.findByPk(clientId, { attributes: ["email"] });

      if (!user) {
        logger.warn(`[GetReferredClientsCount] User not found for clientId: ${clientId}`);
        return 0;
      }

      const where: any = { referrer: user.email };
      if (startDate) where.createdAt = { [Op.gte]: startDate };

      const referredCount = await Referrer.count({ where });

      logger.info(`[GetReferredClientsCount] Client ${clientId} has referred ${referredCount} clients`);
      return referredCount;
    } catch (error) {
      logger.error(`[GetReferredClientsCount] Error for client ${clientId}:`, error);
      return 0;
    }
  }

  /**
   * Get the count of interview prep question answers for a client
   */
  static async getInterviewPrepCount(clientId: string, startDate?: Date): Promise<number> {
    try {
      const where: any = { userId: clientId };
      if (startDate) where.createdAt = { [Op.gte]: startDate };

      const count = await InterviewPrepQuestionAnswer.count({ where });

      logger.info(`[GetInterviewPrepCount] Client ${clientId} has ${count} interview prep records`);
      return count;
    } catch (error) {
      logger.error(`[GetInterviewPrepCount] Error for client ${clientId}:`, error);
      return 0;
    }
  }

  /**
   * Get the count of booked (scheduled) sessions for a client
   */
  static async getBookedSessionsCount(clientId: string, startDate?: Date): Promise<number> {
    try {
      const where: any = {
        clientId,
        sessionStatus: SessionStatus.SCHEDULED,
      };
      if (startDate) where.createdAt = { [Op.gte]: startDate };

      const count = await Session.count({ where });

      logger.info(`[GetBookedSessionsCount] Client ${clientId} has ${count} booked sessions`);
      return count;
    } catch (error) {
      logger.error(`[GetBookedSessionsCount] Error for client ${clientId}:`, error);
      return 0;
    }
  }

  /**
   * Get the count of interview panel sessions scheduled for a client
   */
  static async getInterviewsScheduledCount(clientId: string, startDate?: Date): Promise<number> {
    try {
      const where: any = {
        clientId,
        sessionType: SessionType.INTERVIEW_PANEL,
      };
      if (startDate) where.createdAt = { [Op.gte]: startDate };

      const count = await Session.count({ where });

      logger.info(`[GetInterviewsScheduledCount] Client ${clientId} has ${count} interviews scheduled`);
      return count;
    } catch (error) {
      logger.error(`[GetInterviewsScheduledCount] Error for client ${clientId}:`, error);
      return 0;
    }
  }

  /**
   * Get the count of sessions for a client (all types)
   * @deprecated Use getBookedSessionsCount / getInterviewsScheduledCount for specific counts
   */
  static async getSessionCount(clientId: string, startDate?: Date): Promise<number> {
    try {
      const where: any = { clientId };
      if (startDate) where.createdAt = { [Op.gte]: startDate };

      const count = await Session.count({ where });

      logger.info(`[GetSessionCount] Client ${clientId} has ${count} sessions`);
      return count;
    } catch (error) {
      logger.error(`[GetSessionCount] Error for client ${clientId}:`, error);
      return 0;
    }
  }

  /**
   * Get client-specific statistics by querying the database directly.
   * Accepts an optional period string for time-range filtering.
   */
  static async getClientStatistics(clientId: string, period?: string): Promise<ApplicationStatistics> {
    const startDate = this.getPeriodStartDate(period) ?? undefined;

    const appWhere: any = { client: clientId, isDeleted: false };
    if (startDate) appWhere.createdAt = { [Op.gte]: startDate };

    const [
      totalApplications,
      successCount,
      failedCount,
      pendingCount,
      totalReferredClients,
      interviewPrepCount,
      bookedSessionsCount,
      interviewsScheduledCount,
    ] = await Promise.all([
      Application.count({ where: appWhere }),
      Application.count({ where: { ...appWhere, status: { [Op.iLike]: "%success%" } } }),
      Application.count({ where: { ...appWhere, status: { [Op.iLike]: "%fail%" } } }),
      Application.count({ where: { ...appWhere, status: { [Op.iLike]: "%pending%" } } }),
      this.getReferredClientsCount(clientId, startDate),
      this.getInterviewPrepCount(clientId, startDate),
      this.getBookedSessionsCount(clientId, startDate),
      this.getInterviewsScheduledCount(clientId, startDate),
    ]);

    return {
      totalApplications,
      successCount,
      failedCount,
      pendingCount,
      successRate: totalApplications > 0 ? (successCount / totalApplications) * 100 : 0,
      failureRate: totalApplications > 0 ? (failedCount / totalApplications) * 100 : 0,
      countBySource: {},
      countByMode: {},
      countByCountry: {},
      countByStatus: {},
      lastCalculatedAt: new Date(),
      totalReferredClients,
      interviewPrepCount,
      bookedSessionsCount,
      interviewsScheduledCount,
    };
  }

  /**
   * Record new application for both global and client summaries
   * Call this when a new application is created
   */
  static async recordApplication(clientId: string, data: {
    source?: string;
    mode?: string;
    country?: string;
    botId?: string;
  }): Promise<void> {
    // Update global summary
    const globalSummary = await this.getGlobalSummary();
    await globalSummary.increment(["totalApplications", "pendingCount"]);

    // Update global countBySource
    if (data.source) {
      const countBySource = { ...globalSummary.countBySource } as Record<string, number>;
      countBySource[data.source] = (countBySource[data.source] || 0) + 1;
      await globalSummary.update({ countBySource });
    }

    // Update client-specific summary
    const clientSummary = await this.getOrCreateClientSummary(clientId);
    await clientSummary.increment(["totalApplications", "pendingCount"]);

    // Update client countBySource
    if (data.source) {
      const countBySource = { ...clientSummary.countBySource } as Record<string, number>;
      countBySource[data.source] = (countBySource[data.source] || 0) + 1;
      await clientSummary.update({ countBySource });
    }

    // Update client countByMode
    if (data.mode) {
      const countByMode = { ...clientSummary.countByMode } as Record<string, number>;
      countByMode[data.mode] = (countByMode[data.mode] || 0) + 1;
      await clientSummary.update({ countByMode });
    }

    await globalSummary.update({ lastCalculatedAt: new Date() });
    await clientSummary.update({ lastCalculatedAt: new Date() });

    logger.info(`[RecordApplication] Recorded application for client ${clientId}`);
  }

  /**
   * Record status change for both global and client summaries
   */
  static async recordApplicationStatusChange(
    clientId: string,
    oldStatus: string | null,
    newStatus: string
  ): Promise<void> {
    const successStatuses = ["success", "completed", "accepted", "submitted"];
    const failedStatuses = ["failed", "rejected", "error"];

    // Update global summary
    const globalSummary = await this.getGlobalSummary();
    const globalCountByStatus = { ...globalSummary.countByStatus } as Record<string, number>;
    
    if (oldStatus && globalCountByStatus[oldStatus]) {
      globalCountByStatus[oldStatus] = Math.max(0, globalCountByStatus[oldStatus] - 1);
    }
    globalCountByStatus[newStatus] = (globalCountByStatus[newStatus] || 0) + 1;

    if (successStatuses.includes(newStatus.toLowerCase())) {
      await globalSummary.increment("successCount");
      await globalSummary.decrement("pendingCount");
    } else if (failedStatuses.includes(newStatus.toLowerCase())) {
      await globalSummary.increment("failedCount");
      await globalSummary.decrement("pendingCount");
    }
    await globalSummary.update({ countByStatus: globalCountByStatus, lastCalculatedAt: new Date() });

    // Update client summary
    const clientSummary = await this.getOrCreateClientSummary(clientId);
    const clientCountByStatus = { ...clientSummary.countByStatus } as Record<string, number>;
    
    if (oldStatus && clientCountByStatus[oldStatus]) {
      clientCountByStatus[oldStatus] = Math.max(0, clientCountByStatus[oldStatus] - 1);
    }
    clientCountByStatus[newStatus] = (clientCountByStatus[newStatus] || 0) + 1;

    if (successStatuses.includes(newStatus.toLowerCase())) {
      await clientSummary.increment("successCount");
      await clientSummary.decrement("pendingCount");
    } else if (failedStatuses.includes(newStatus.toLowerCase())) {
      await clientSummary.increment("failedCount");
      await clientSummary.decrement("pendingCount");
    }
    await clientSummary.update({ countByStatus: clientCountByStatus, lastCalculatedAt: new Date() });

    logger.info(`[RecordApplicationStatusChange] Client ${clientId}: ${oldStatus} -> ${newStatus}`);
  }

  /**
   * Recalculate client-specific statistics from database
   */
  static async recalculateClientStatistics(clientId: string): Promise<ApplicationStatistics> {
    logger.info(`[RecalculateClientStatistics] Starting for client ${clientId}...`);

    const [
      totalApplications,
      successCount,
      failedCount,
      pendingCount,
      countBySource,
      countByMode,
      countByStatus,
    ] = await Promise.all([
      Application.count({ where: { client_id: clientId } }),
      
      Application.count({
        where: {
          client_id: clientId,
          Status: { [Op.iLike]: "%success%" },
        },
      }),
      
      Application.count({
        where: {
          client_id: clientId,
          Status: { [Op.iLike]: "%fail%" },
        },
      }),
      
      Application.count({
        where: {
          client_id: clientId,
          Status: { [Op.iLike]: "%pending%" },
        },
      }),
      
      Application.findAll({
        attributes: [
          "Application_Source",
          [sequelize.fn("COUNT", sequelize.col("id")), "count"],
        ],
        where: { client_id: clientId },
        group: ["Application_Source"],
        raw: true,
      }).then((results: any[]) => {
        const counts: Record<string, number> = {};
        results.forEach((r) => {
          counts[r.Application_Source || "Unknown"] = Number(r.count);
        });
        return counts;
      }),
      
      Application.findAll({
        attributes: [
          "Application_Mode",
          [sequelize.fn("COUNT", sequelize.col("id")), "count"],
        ],
        where: { client_id: clientId },
        group: ["Application_Mode"],
        raw: true,
      }).then((results: any[]) => {
        const counts: Record<string, number> = {};
        results.forEach((r) => {
          counts[r.Application_Mode || "Unknown"] = Number(r.count);
        });
        return counts;
      }),
      
      Application.findAll({
        attributes: ["Status", [sequelize.fn("COUNT", sequelize.col("id")), "count"]],
        where: { client_id: clientId },
        group: ["Status"],
        raw: true,
      }).then((results: any[]) => {
        const counts: Record<string, number> = {};
        results.forEach((r) => {
          counts[r.Status || "Unknown"] = Number(r.count);
        });
        return counts;
      }),
    ]);

    const summary = await this.getOrCreateClientSummary(clientId);
    await summary.update({
      totalApplications,
      successCount,
      failedCount,
      pendingCount,
      countBySource,
      countByMode,
      countByStatus,
      lastCalculatedAt: new Date(),
    });

    logger.info(`[RecalculateClientStatistics] Client ${clientId}: Total ${totalApplications}`);

    return this.getClientStatistics(clientId);
  }

  /**
   * Get all client summaries (for admin dashboard)
   */
  static async getAllClientSummaries(): Promise<ApplicationSummary[]> {
    return ApplicationSummary.findAll({
      where: { summaryType: SummaryType.BY_CLIENT },
      order: [["totalApplications", "DESC"]],
    });
  }

  /**
   * Get client summary
   */
  static async getClientSummary(clientId: string): Promise<ApplicationSummary | null> {
    return ApplicationSummary.findOne({
      where: {
        summaryType: SummaryType.BY_CLIENT,
        clientId,
      },
    });
  }

  /**
   * Reset all counts to zero
   */
  static async resetCounts(): Promise<void> {
    const summary = await this.getGlobalSummary();
    await summary.update({
      totalApplications: 0,
      successCount: 0,
      failedCount: 0,
      pendingCount: 0,
      countBySource: {},
      countByMode: {},
      countByCountry: {},
      countByStatus: {},
      countByBot: {},
      lastCalculatedAt: new Date(),
    });
    logger.info("[ResetCounts] All counts reset to zero");
  }
}
