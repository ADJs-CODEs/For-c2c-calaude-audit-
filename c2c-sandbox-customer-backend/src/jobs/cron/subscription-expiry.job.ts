import cron from "node-cron";
import { Op } from "sequelize";
import { getServiceLogger } from "../../utils/createLogger";
import { Plan } from "../../models/v1/plan.model";
import { User } from "../../models/v1/user.model";
import { Feature } from "../../models/v1/feature.model";
import { sendStandardSlackNotification } from "../../utils/slack-helpers";
import { SlackChannel, SlackSeverity, SlackNode, SlackProvider, SlackEventType } from "../../utils/enum";
import { getFrontendUrl } from "../../utils/helpers";
import { recordCronJobRun } from "../../services/health.service";

const logger = getServiceLogger("subscription-expiry-job");

/**
 * Check for expired subscriptions and update them
 * - Sets hasExpired to true for plans past their expiration date
 * - Sends Slack notification for each expired subscription
 */
export async function checkExpiredSubscriptions(): Promise<void> {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Find all plans that have expired but not marked as expired yet
    const expiredPlans = await Plan.findAll({
      where: {
        expiresAt: {
          [Op.lt]: today, // expiration date is before today
        },
        hasExpired: false, // not yet marked as expired
        paymentStatus: "completed", // only completed payments
      },
      include: [
        {
          model: User,
          as: "user",
          attributes: ["id", "firstName", "lastName", "email"],
        },
        {
          model: Feature,
          as: "feature",
          attributes: ["id", "title"],
        },
      ],
    });

    if (expiredPlans.length === 0) {
      logger.info("No expired subscriptions found");
      return;
    }

    logger.info(`Found ${expiredPlans.length} expired subscription(s) to process`);

    // Process each expired plan
    for (const plan of expiredPlans) {
      try {
        const user = plan.user;
        const feature = plan.feature;
        const fullName = user ? `${user.firstName} ${user.lastName || ""}`.trim() : "Unknown User";
        const email = user?.email || "Unknown email";
        const planTitle = feature?.title || plan.title || "Unknown Plan";

        // Update plan to expired
        await plan.update({ hasExpired: true });

        logger.info(`Marked plan ${plan.id} as expired for user ${user?.id}`);

        // Send Slack notification about expired subscription
        const frontendUrl = getFrontendUrl();
        
        setImmediate(async () => {
          try {
            await sendStandardSlackNotification({
              node: SlackNode.APPLICATION,
              provider: SlackProvider.SYSTEM,
              severity: SlackSeverity.INFO,
              type: SlackEventType.SUBSCRIPTION_CANCEL,
              host: "subscription-expiry-job",
              channel: SlackChannel.TOWN_CRIER,
              teamMentions: "CSM",
              body: `🔔 *Subscription Expired*\n\n` +
                `*User:* ${fullName}\n` +
                `*Email:* ${email}\n` +
                `*Plan:* ${planTitle}\n` +
                `*Expired On:* ${plan.expiresAt ? new Date(plan.expiresAt).toLocaleDateString() : "N/A"}\n` +
                `*Payment Amount:* ${plan.paymentAmount} ${plan.paymentCurrency || "AUD"}\n\n` +
                `View user profile: ${frontendUrl}/admin-dashboard/users/${user?.id}\n` + 
                `Next steps: Review the expired subscription and follow up with the customer as a returning client if necessary.`,
            });
          } catch (slackError) {
            logger.error(`Failed to send Slack notification for plan ${plan.id}: ${slackError}`);
          }
        });
      } catch (planError) {
        logger.error(`Failed to process expired plan ${plan.id}: ${planError}`);
      }
    }

    logger.info(`Processed ${expiredPlans.length} expired subscription(s)`);
    recordCronJobRun("subscription-expiry", true);
  } catch (error) {
    recordCronJobRun("subscription-expiry", false, (error as Error).message);
    logger.error("Error checking expired subscriptions:", error);
  }
}

/**
 * Create the subscription expiry cron job
 * Runs daily at midnight (00:00)
 */
export function createSubscriptionExpiryJob() {
  // Run every day at midnight: "0 0 * * *"
  // For testing, you can use every minute: "* * * * *"
  const job = cron.schedule("0 0 * * *", async () => {
    logger.info("Checking for expired subscriptions...");
    await checkExpiredSubscriptions();
  });

  return job;
}