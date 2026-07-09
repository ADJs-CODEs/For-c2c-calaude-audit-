import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import ApiResponse from "../../utils/apiResponse";
import { getAllFeatures, getFeatureById, getFeaturesByTier } from "../../services/feature.service";
import { SubscriptionTier } from "../../models/v1/feature.model";

const logger = getServiceLogger("feature-controller");

/**
 * Get all features
 * @route GET /api/v1/features
 * @access Public
 */
export const handleGetAllFeatures = catchAsyncError(
  async (req: Request, res: Response) => {
    const { isActive, tier, locationId } = req.query;

    // Build filter options
    const options: any = {};
    
    if (isActive !== undefined) {
      options.isActive = isActive === "true";
    }
    
    if (tier && Object.values(SubscriptionTier).includes(tier as SubscriptionTier)) {
      options.tier = tier as SubscriptionTier;
    }
    
    if (locationId) {
      options.locationId = locationId as string;
    }

    const features = await getAllFeatures(options);

    logger.info(`Retrieved ${features.length} features`);

    res.status(200).json(ApiResponse.success({ data: features, message: "Features retrieved successfully" }));
  },
);

/**
 * Get feature by ID
 * @route GET /api/v1/features/:id
 * @access Public
 */
export const handleGetFeatureById = catchAsyncError(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    if (!id) {
      throw new ErrorHandler("Feature ID is required", 400);
    }

    const feature = await getFeatureById(id);

    if (!feature) {
      throw new ErrorHandler("Feature not found", 404);
    }

    logger.info(`Retrieved feature with ID: ${id}`);

    res.status(200).json(ApiResponse.success({ data: feature, message: "Feature retrieved successfully" }));
  },
);

/**
 * Get features by subscription tier
 * @route GET /api/v1/features/tier/:tier
 * @access Public
 */
export const handleGetFeaturesByTier = catchAsyncError(
  async (req: Request, res: Response) => {
    const { tier } = req.params;

    if (!tier || !Object.values(SubscriptionTier).includes(tier as SubscriptionTier)) {
      throw new ErrorHandler("Invalid subscription tier", 400);
    }

    const features = await getFeaturesByTier(tier as SubscriptionTier);

    logger.info(`Retrieved ${features.length} features for tier: ${tier}`);

    res.status(200).json(ApiResponse.success({ data: features, message: `Features for ${tier} tier retrieved successfully` }));
  },
);
