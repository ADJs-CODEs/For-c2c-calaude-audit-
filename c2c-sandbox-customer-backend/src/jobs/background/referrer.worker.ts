import { Job } from "bullmq";
import { getServiceLogger } from "../../utils/createLogger";
import { createWorker, getQueue } from "../../config/bullMQ";
import { handleReferrerLogic } from "../../services/referrer.service";
import { Referrer } from "../../models/v1/referrer.model";
import { Feature, SubscriptionTier } from "../../models/v1/feature.model";
import { Plan } from "../../models/v1/plan.model";
import { User } from "../../models/v1/user.model";
import { Profile } from "../../models/v1/profile.model";
import { Partner } from "../../models/v1/partner.model";
import { SlackService } from "../../services/slack.service";
import {
  SlackNode,
  SlackProvider,
  SlackSeverity,
  SlackEventType,
  SlackChannel,
  RevenueStatus,
} from "../../utils/enum";
import { getFrontendUrl, getFullName } from "../../utils/helpers";
import { getEnvironmentFromHost } from "../../utils/slack-helpers";
import { handleCampaignManagement } from "../../services/campaign.service";

const logger = getServiceLogger("referrer-worker");

export const REFERRER_QUEUE = "referrer";

interface ReferrerJobPayload {
  type: "handle-referrer";
  refType: string;
  refEmail: string;
  firstName: string;
  lastName: string;
  middleName?: string;
}

interface EmeraldPlanCreationPayload {
  userId: string;
  referrerEmail: string;
  referrerRole: string;
  host: string,
}

export class ReferrerService {
  static async handleReferrer(
    data: Omit<ReferrerJobPayload, "type">,
  ): Promise<void> {
    await getQueue(REFERRER_QUEUE).add("handle-referrer", {
      type: "handle-referrer",
      ...data,
    } satisfies ReferrerJobPayload);

    logger.info(`Referrer job queued → ${data.refType}: ${data.refEmail}`);
  }

  /**
   * Create and activate Emerald plan for a user referred by a partner
   * @param payload - Contains userId, referrerEmail, and referrerRole
   */
  static async handleEmeraldPlanCreation(
    payload: EmeraldPlanCreationPayload,
  ): Promise<void> {
    const { userId, referrerEmail, referrerRole, host } = payload;

    try {
      logger.info(
        `[Emerald Plan] Starting plan creation for user: ${userId}, referrer: ${referrerEmail}`,
      );

      // 1. Get the Emerald feature
      const emeraldFeature = await Feature.findOne({
        where: { tier: SubscriptionTier.EMERALD, isActive: true },
      });

      if (!emeraldFeature) {
        throw new Error(
          "Emerald feature not found or is not active in the database",
        );
      }

      logger.info(
        `[Emerald Plan] Emerald feature found: ${emeraldFeature.id}`,
      );

      // 2. Get user
      const user = await User.findOne({
        where: { id: userId },
      });

      if (!user) {
        throw new Error(`User not found: ${userId}`);
      }

      logger.info(`[Emerald Plan] User found: ${user.email}`);

      // 3. Get user's primary profile
      const primaryProfile = await Profile.findOne({
        where: { userId, name: "primary" },
      });

      if (!primaryProfile) {
        logger.warn(
          `[Emerald Plan] No primary profile found for user: ${userId}`,
        );
        return;
      }

      logger.info(
        `[Emerald Plan] Primary profile found: ${primaryProfile.id}`,
      );

      // 4. Create the Plan
      const newPlan = await Plan.create({
        userId,
        featureId: emeraldFeature.id,
        title: emeraldFeature.title,
        profileIds: [primaryProfile.id],
        validityPeriod: emeraldFeature.validityPeriod,
        paymentStatus: "completed", // Free plan activation
        paymentAmount: 0,
        paymentCurrency: "AUD",
      });

      logger.info(
        `[Emerald Plan] Plan created successfully: ${newPlan.id}`,
      );

      // 5. Update user subscription status
      await user.update({
        isUserSubscribed: true,
        plan: "Emerald",
        hasActiveSubscription: true,
        referrROle: "partner",
      });

      logger.info(`[Emerald Plan] User updated with subscription status`);

      // Update referral status to PAID now that user has an active subscription
      const referralRecord = await Referrer.findOne({ where: { userId } });
      if (referralRecord) {
        await referralRecord.update({ referralStatus: RevenueStatus.PAID });
        logger.info(`[Emerald Plan] Referral status updated to PAID for user: ${userId}`);
      }

      // 6. Update profile with plan reference
      await primaryProfile.update({
        planId: newPlan.id,
        isActive: true,
      });

      logger.info(
        `[Emerald Plan] Profile updated with plan reference`,
      );

      try {
        await handleCampaignManagement(
          host,
          {
            firstName: user.firstName,
            middleName: user.middleName,
            lastName: user.lastName || "",
            email: user.email,
            uniqueId: user.uniqueId || "",
            country: user.country,
            id: user.id,
          },
          emeraldFeature.title,
          userId,
          getFrontendUrl()
        );
      } catch (error) {
        logger.error(`Campaign management failed: ${error}`);
      }

      // 7. Get referrer details for Slack notification
      const referrerUser = await User.findOne({
        where: { email: referrerEmail },
        include: [
          {
            model: Partner,
            required: false,
          },
        ],
      });

      const referrerName = referrerUser
        ? getFullName({
            firstName: referrerUser.firstName,
            lastName: referrerUser.lastName,
            middleName: referrerUser.middleName,
          })
        : referrerEmail;

      // 8. Send Slack notification
      const location = getEnvironmentFromHost(host);
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        type: SlackEventType.SUBSCRIPTION_UPDATE,
        channel: SlackChannel.CRY_WOLF,
        trigger: `Emerald plan activated via partner referral: ${referrerName}`,
        teamMentions: "CSM",
        body: `Emerald plan has been successfully activated for a referred user.
What happened: ${getFullName({
          firstName: user.firstName,
          lastName: user.lastName,
          middleName: user.middleName,
        })} has been activated with the Emerald plan through a referral from ${referrerName} (${referrerRole}).
Plan Details:
- Plan ID: ${newPlan.id}
- Tier: Emerald
- Validity Period: ${emeraldFeature.validityPeriod}
- User Email: ${user.email}
Referrer Details:
- Email: ${referrerEmail}
- Role: ${referrerRole}
Next steps: CSM team to monitor the referral and track conversion metrics.`,
      });

      logger.info(
        `[Emerald Plan] Slack notification sent for user: ${userId}`,
      );
      logger.info(
        `[Emerald Plan] Emerald plan activation completed successfully for user: ${userId}`,
      );
    } catch (error: any) {
      logger.error(
        `[Emerald Plan] Error during Emerald plan creation: ${error.message}`,
        error,
      );
      // Don't throw - allow the registration to complete even if plan creation fails
    }
  }
}

export const referralProcessor = async (job: Job<ReferrerJobPayload>) => {
  const { refType, refEmail, firstName, lastName, middleName } = job.data;

  await handleReferrerLogic(refType, refEmail, firstName, lastName, middleName);

  logger.info(`Referrer logic completed → ${refType}: ${refEmail}`);
};
