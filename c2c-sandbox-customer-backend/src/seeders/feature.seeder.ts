import { Feature, SubscriptionTier } from "../models/v1/feature.model";
import { getServiceLogger } from "../utils/createLogger";

const logger = getServiceLogger("feature-seeder");

/**
 * Subscription Plan Data
 * All prices are in AUD (base currency)
 */
const subscriptionPlans = [
  {
    title: "Free",
    tier: SubscriptionTier.FREE,
    price: 0.0,
    jobApplications: 1,
    cvResumeRequests: 0,
    screeningPrep: 0,
    interviewPrep: 0,
    resumeDevelopment: 0,
    validityPeriod: "1 month",
    pauseOptionMonths: 0,
    subscriptionBreak: "1 month Subscription With 0 months Pause Option",
    profileLimit: 1,
    isTopUp: false,
    description: "Free tier with limited features for trial users",
    isActive: true,
  },
  {
    title: "Copper",
    tier: SubscriptionTier.COPPER,
    price: 500.0,
    jobApplications: 1,
    cvResumeRequests: 0,
    screeningPrep: 0,
    interviewPrep: 0,
    resumeDevelopment: 0,
    validityPeriod: "12 months",
    pauseOptionMonths: 6,
    subscriptionBreak:
      "Subscription Top-up Upgrade (Additional Profile Bolt-On that inherits predecessor privileges)",
    profileLimit: 1,
    isTopUp: true,
    description:
      "Subscription Top-up Upgrade - Additional Profile Bolt-On that inherits predecessor privileges",
    isActive: true,
  },
  {
    title: "Bronze",
    tier: SubscriptionTier.BRONZE,
    price: 700.0,
    jobApplications: 1,
    cvResumeRequests: 1,
    screeningPrep: 0,
    interviewPrep: 0,
    resumeDevelopment: 1,
    validityPeriod: "6 months",
    pauseOptionMonths: 0,
    subscriptionBreak:
      "6 months Subscription With 0 months Pause Option Before Duration Hard End Date",
    profileLimit: 1,
    isTopUp: false,
    description:
      "Bronze Plan - 6 months subscription with 1 CV/Resume Uplift/Re-development Request and 1 Client Profile Application",
    isActive: true,
  },
  {
    title: "Coral",
    tier: SubscriptionTier.CORAL,
    price: 850.0,
    jobApplications: 1,
    cvResumeRequests: 1,
    screeningPrep: 1,
    interviewPrep: 1,
    resumeDevelopment: 1,
    validityPeriod: "6 months",
    pauseOptionMonths: 0,
    subscriptionBreak:
      "6 months Subscription With 0 months Pause Option Before Duration Hard End Date",
    profileLimit: 1,
    isTopUp: false,
    description:
      "Coral Plan - 6 months subscription with screening prep, interview prep, and resume development",
    isActive: true,
  },
  {
    title: "Silver",
    tier: SubscriptionTier.SILVER,
    price: 1000.0,
    jobApplications: 1,
    cvResumeRequests: 1,
    screeningPrep: 0,
    interviewPrep: 0,
    resumeDevelopment: 1,
    validityPeriod: "12 months",
    pauseOptionMonths: 6,
    subscriptionBreak:
      "12 Months Subscription With 6 months Pause Option Before Duration Hard End Date",
    profileLimit: 1,
    isTopUp: false,
    description:
      "Silver Plan - 12 months subscription with 6 months pause option, 1 CV/Resume Uplift/Re-development Request and 1 Client Profile Application",
    isActive: true,
  },
  {
    title: "Gold",
    tier: SubscriptionTier.GOLD,
    price: 1200.0,
    jobApplications: 2,
    cvResumeRequests: 1,
    screeningPrep: 0,
    interviewPrep: 0,
    resumeDevelopment: 1,
    validityPeriod: "12 months",
    pauseOptionMonths: 0,
    subscriptionBreak:
      "12 months Subscription With 0 months Pause Option Before Duration Hard End Date",
    profileLimit: 2,
    isTopUp: false,
    description:
      "Gold Plan - 12 months subscription with 1 CV/Resume Uplift/Re-development Request and 2 Client Profile Applications",
    isActive: true,
  },
  {
    title: "Emerald",
    tier: SubscriptionTier.EMERALD,
    price: 1500.0,
    jobApplications: 2,
    cvResumeRequests: 2,
    screeningPrep: 1,
    interviewPrep: 1,
    resumeDevelopment: 2,
    validityPeriod: "12 months",
    pauseOptionMonths: 6,
    subscriptionBreak:
      "12 months Subscription With 6 months Pause Option Before Duration Hard End Date",
    profileLimit: 2,
    isTopUp: false,
    description:
      "Emerald Plan - 12 months subscription with 2 CV/Resume Uplift/Re-development Requests, 2 Client Profile Applications, screening and interview prep",
    isActive: true,
  },
  {
    title: "Platinum",
    tier: SubscriptionTier.PLATINUM,
    price: 1500.0,
    jobApplications: 2,
    cvResumeRequests: 1,
    screeningPrep: 0,
    interviewPrep: 0,
    resumeDevelopment: 1,
    validityPeriod: "12 months",
    pauseOptionMonths: 6,
    subscriptionBreak:
      "12 months Subscription With 6 months Pause Option Before Duration Hard End Date",
    profileLimit: 2,
    isTopUp: false,
    description:
      "Platinum Plan - 12 months subscription with 6 months pause option, 1 CV/Resume Uplift/Re-development Request and 2 Client Profile Applications",
    isActive: true,
  },
];

/**
 * Seed features into the database
 * @param locationIds - Array of location IDs to associate with plans
 */
export const seedFeatures = async (
  locationIds: string[] = [],
): Promise<void> => {
  try {
    logger.info("Starting feature seeding...");

    // Check if features already exist
    const existingCount = await Feature.count();

    if (existingCount > 0) {
      logger.info(
        `Features already seeded (${existingCount} records found). Skipping seed.`,
      );
      return;
    }

    // Create all subscription plans
    const createdFeatures = await Feature.bulkCreate(
      subscriptionPlans.map((plan) => ({
        ...plan,
        locationIds,
      })),
    );

    logger.info(
      `Successfully seeded ${createdFeatures.length} subscription plans`,
    );

    // Log each created plan
    createdFeatures.forEach((feature) => {
      logger.info(
        `Created plan: ${feature.title} - $${feature.price} AUD (${feature.validityPeriod})`,
      );
    });
  } catch (error: any) {
    logger.error(`Failed to seed features: ${error.message}`);
    throw error;
  }
};

/**
 * Re-seed features (delete all existing and create new)
 * @param locationIds - Array of location IDs to associate with plans
 */
export const reseedFeatures = async (
  locationIds: string[] = [],
): Promise<void> => {
  try {
    logger.info("Starting feature re-seeding...");

    // Delete all existing features
    await Feature.destroy({ where: {}, truncate: true });
    logger.info("Deleted existing features");

    // Create all subscription plans
    const createdFeatures = await Feature.bulkCreate(
      subscriptionPlans.map((plan) => ({
        ...plan,
        locationIds,
      })),
    );

    logger.info(
      `Successfully re-seeded ${createdFeatures.length} subscription plans`,
    );

    // Log each created plan
    createdFeatures.forEach((feature) => {
      logger.info(
        `Created plan: ${feature.title} - $${feature.price} AUD (${feature.validityPeriod})`,
      );
    });
  } catch (error: any) {
    logger.error(`Failed to re-seed features: ${error.message}`);
    throw error;
  }
};

/**
 * Get all active subscription plans
 */
export const getActivePlans = async (): Promise<Feature[]> => {
  try {
    return await Feature.findAll({
      where: { isActive: true },
      order: [["price", "ASC"]],
    });
  } catch (error: any) {
    logger.error(`Failed to get active plans: ${error.message}`);
    throw error;
  }
};

/**
 * Get plan by tier
 */
export const getPlanByTier = async (tier: SubscriptionTier): Promise<Feature | null> => {
  try {
    return await Feature.findOne({
      where: { tier, isActive: true },
    });
  } catch (error: any) {
    logger.error(`Failed to get plan by tier: ${error.message}`);
    throw error;
  }
};

export { subscriptionPlans };