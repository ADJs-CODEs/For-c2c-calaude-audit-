import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import { User } from "../../models/v1/user.model";
import { sendAcceptSampleAdminEmail, sendContestSampleAdminEmail, sendContestSampleClientEmail } from "../../services/email.service";
import { sendStandardSlackNotification } from "../../utils/slack-helpers";
import { getFullName } from "../../utils/helpers";
import {
  SlackNode,
  SlackProvider,
  SlackSeverity,
  SlackEventType,
  SlackChannel,
} from "../../utils/enum";

const logger = getServiceLogger("sample-results-controller");

/**
 * Contest sample results — notifies admin and client via email + Slack
 */
export const contestSampleResults = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const fullName = getFullName(user);
    const host = String(req.headers.host || req.headers.origin || "localhost");

    res.apiSuccess({}, "Admin has been notified, you would be redirected to update your job preferences", 200);

    setImmediate(async () => {
      try {
        await Promise.all([
          sendContestSampleAdminEmail({
            clientName: fullName,
            clientEmail: user.email,
          }),
          sendContestSampleClientEmail({
            firstName: user.firstName,
            email: user.email,
          }),
          sendStandardSlackNotification({
            node: SlackNode.MESSAGING,
            provider: SlackProvider.SYSTEM,
            severity: SlackSeverity.INFO,
            type: SlackEventType.SYSTEM_NOTIFICATION,
            trigger: "Sample result contested",
            body: `${fullName} (Email: ${user.email}) has contested their sample result.\nImmediate impact: Admin notified for review.`,
            channel: SlackChannel.CRY_WOLF,
            host,
          }),
        ]);
      } catch (err) {
        logger.error(`contestSampleResults background tasks failed for user ${user.id}: ${err}`);
      }
    });

    logger.info(`Sample results contested by user ${user.id}`);
  },
);

/**
 * Accept sample results — updates isSampleResultsAccepted to true, notifies admin via email + Slack
 */
export const acceptSampleResults = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const fullName = getFullName(user);
    const host = String(req.headers.host || req.headers.origin || "localhost");

    await User.update({ isSampleResultsAccepted: true }, { where: { id: user.id } });

    res.apiSuccess({}, "Notification sent successfully", 200);

    setImmediate(async () => {
      try {
        await Promise.all([
          sendAcceptSampleAdminEmail({
            clientName: fullName,
            clientEmail: user.email,
          }),
          sendStandardSlackNotification({
            node: SlackNode.MESSAGING,
            provider: SlackProvider.SYSTEM,
            severity: SlackSeverity.INFO,
            type: SlackEventType.SYSTEM_NOTIFICATION,
            trigger: "Sample result accepted",
            body: `${fullName} (Email: ${user.email}) has accepted their sample result.\nImmediate impact: Admin notified of user acceptance.`,
            channel: SlackChannel.CRY_WOLF,
            host,
          }),
        ]);
      } catch (err) {
        logger.error(`acceptSampleResults background tasks failed for user ${user.id}: ${err}`);
      }
    });

    logger.info(`Sample results accepted by user ${user.id}`);
  },
);
