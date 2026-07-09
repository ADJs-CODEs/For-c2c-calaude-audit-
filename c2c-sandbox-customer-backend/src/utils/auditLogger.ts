import { AuditLogCustomer, AuditAction } from "../models/v1/audit-log.model";
import { getServiceLogger } from "./createLogger";

const logger = getServiceLogger("audit-logger");

/**
 * Log a security-relevant action to the audit trail.
 * This creates a database record for compliance and security review.
 */
export const logAuditEvent = async (
  actorId: string,
  action: AuditAction,
  metadata?: Record<string, any>,
  req?: { ip?: string; headers?: { "user-agent"?: string } },
): Promise<void> => {
  try {
    await AuditLogCustomer.create({
      actorId,
      action,
      metadata: metadata || {},
      ipAddress: req?.ip,
      userAgent: req?.headers?.["user-agent"],
    });
    logger.info(`Audit event logged: ${action} by ${actorId}`);
  } catch (error) {
    // Audit logging should never throw — it must not block the main operation
    logger.error(`Failed to log audit event ${action}: ${error}`);
  }
};