import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import { handleDeferSession, handleWaiveSession } from "../../services/profile.service";
import { sendAdminCriteriaAcceptanceEmail, sendClientCriteriaAcceptanceEmail } from "../../services/email.service";
import { sendStandardSlackNotification } from "../../utils/slack-helpers";
import { getFullName } from "../../utils/helpers";
import {
  SlackNode,
  SlackProvider,
  SlackSeverity,
  SlackEventType,
  SlackChannel,
} from "../../utils/enum";

const logger = getServiceLogger("profile-controller");

/**
 * Defer coaching session
 */
export const deferSession = catchAsyncError(
  async (req: Request, res: Response) => {
    if (req.user?.role === "guest") {
      return res.status(403).json({
        success: false,
        message: "Guests are not allowed to defer sessions",
      });
    }

    const host = req.headers.host || req.headers.origin || "localhost";
    const result = await handleDeferSession(req.user.id, host);

    res.apiSuccess(result, result.message, 200);

    logger.info(`User ${req.user.id} deferred their session`);
  },
);

/**
 * Waive coaching session
 */
export const waiveSession = catchAsyncError(
  async (req: Request, res: Response) => {
    const host = req.headers.host || req.headers.origin || "localhost";
    const result = await handleWaiveSession(req.user.id, host);

    res.apiSuccess(result, result.message, 200);

    logger.info(`User ${req.user.id} waived their session`);
  },
);

/**
 * Notify admin of criteria acceptance
 */
export const notifyAdmin = catchAsyncError(
  async (req: Request, res: Response) => {
    const { Notifydata, id, status } = req.body;
    const user = req.user;
    const fullName = getFullName(user);

    res.apiSuccess({}, "Admin notification successful.", 200);

    setImmediate(async () => {
      try {
        await Promise.all([
          sendAdminCriteriaAcceptanceEmail({
            clientName: fullName,
            clientEmail: user.email,
            details: Notifydata ?? null,
            adminLink: `/admin-dashboard/documents`,
          }),
          sendClientCriteriaAcceptanceEmail({
            firstName: user.firstName,
            email: user.email,
            details: Notifydata ?? null,
          }),
          sendStandardSlackNotification({
            node: SlackNode.MESSAGING,
            provider: SlackProvider.SYSTEM,
            severity: SlackSeverity.INFO,
            type: SlackEventType.SYSTEM_NOTIFICATION,
            trigger: "Criteria acceptance updated",
            body: `${fullName} (Email: ${user.email}) has updated their criteria acceptance.\nImmediate impact: Admin informed of criteria update.`,
            channel: SlackChannel.CRY_WOLF,
          }),
        ]);
      } catch (err) {
        logger.error(`notifyAdmin background tasks failed for user ${user.id}: ${err}`);
      }
    });

    logger.info(`notifyAdmin triggered by user ${user.id}`);
  },
);