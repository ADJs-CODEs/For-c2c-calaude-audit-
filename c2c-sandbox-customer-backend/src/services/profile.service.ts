import { User } from "../models/v1/user.model";
import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { hopeUserIdExists } from "../utils/user-helper";
import { SlackService } from "./slack.service";
import {
  sendDeferSessionTeamEmail,
  sendDeferSessionClientEmail,
  sendWaiveSessionTeamEmail,
} from "./email.service";
import {
  SlackChannel,
  SlackEventType,
  SlackNode,
  SlackProvider,
  SlackSeverity,
  Role,
} from "../utils/enum";
import { getEnvironmentFromHost } from "../utils/slack-helpers";
import { TEAM_EMAIL } from "../config/env";

const logger = getServiceLogger("profile-service");

/**
 * Handle session deferral request
 * @param userId - The ID of the user requesting deferral
 * @param host - Host for notifications
 * @returns Success status and message
 */
export const handleDeferSession = async (userId: string, host: string) => {
  // Validate user exists
  const user = await hopeUserIdExists(userId);

  if (user.role === Role.GUEST) {
    throw new ErrorHandler("Guests are not allowed to defer sessions", 403);
  }

  const location = getEnvironmentFromHost(host);
  const { email, firstName, lastName } = user;

  // Send notifications
  setImmediate(async () => {
    try {
      await Promise.all([
        // Email to team
        sendDeferSessionTeamEmail({
          email,
          name: `${firstName} ${lastName}`,
        }),

        // Email to client
        sendDeferSessionClientEmail({
          email,
          name: `${firstName} ${lastName}`,
        }),

        // Slack notification
        SlackService.notify({
          location,
          host,
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: `Session Deferral: ${email}`,
          type: SlackEventType.USER_TRIGGERED,
          channel: SlackChannel.CRY_WOLF,
          body: `Client requested to defer performance coaching session.
What happened: ${firstName} ${lastName} (${email}) has requested to defer their session.
Immediate impact: User record updated with deferred status.
Next steps: Support team to follow up regarding rescheduling.`
        }),
      ]);

      logger.info(`✅ All notifications sent for session deferral: ${email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send notifications for session deferral: ${error.message}`);
    }
  });

  // Update user's record
  await user.update({
    hasDeferredSession: true,
    lastDeferralRequest: new Date(),
    sessionStatus: "deferred",
  });

  logger.info(`User ${userId} deferred their session`);

  return {
    success: true,
    message: "Session deferred successfully. The support team will contact you shortly for rescheduling.",
  };
};

/**
 * Handle session waive request
 * @param userId - The ID of the user waiving their session
 * @param host - Host for notifications
 * @returns Success status and message
 */
export const handleWaiveSession = async (userId: string, host: string) => {
  // Validate user exists
  const user = await hopeUserIdExists(userId);

  const location = getEnvironmentFromHost(host);
  const { email, firstName, lastName } = user;

  // Send notifications
  setImmediate(async () => {
    try {
      await Promise.all([
        sendWaiveSessionTeamEmail({
          email,
          name: `${firstName} ${lastName}`,
        }),
        SlackService.notify({
          location,
          host,
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: `Waive Session Alert: ${email}`,
          type: SlackEventType.USER_TRIGGERED,
          channel: SlackChannel.CRY_WOLF,
          body: `Client waived performance coaching session.
What happened: ${firstName} ${lastName} (${email}) has opted to waive their coaching session.
Next steps: Review client record to ensure this preference is noted.`
        }),
      ]);

      logger.info(`✅ All notifications sent for session waiver: ${email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send notifications for session waiver: ${error.message}`);
    }
  });

  // Update user's record
  await user.update({
    hasWaivedSession: true,
    lastWaiverRequest: new Date(),
    sessionStatus: "waived",
  });

  logger.info(`User ${userId} waived their session`);

  return {
    success: true,
    message: "Session waived successfully. Your preference has been recorded.",
  };
};