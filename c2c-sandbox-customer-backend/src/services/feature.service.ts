import { Feature, SubscriptionTier } from "../models/v1/feature.model";
import { Location } from "../models/v1/location.model";
import { getServiceLogger } from "../utils/createLogger";
import { Op, Sequelize } from "sequelize";

const logger = getServiceLogger("feature-service");

export interface GetAllFeaturesOptions {
  isActive?: boolean;
  tier?: SubscriptionTier;
  locationId?: string;
}

/**
 * Get all features with optional filtering
 * @param options - Filter options
 * @returns Array of features with their associated locations
 */
export const getAllFeatures = async (options: GetAllFeaturesOptions = {}) => {
  const { isActive, tier, locationId } = options;

  // Build where clause
  const whereClause: any = {};
  
  if (isActive !== undefined) {
    whereClause.isActive = isActive;
  }
  
  if (tier) {
    whereClause.tier = tier;
  }
  
  const effectiveLocationId = locationId || "f024bf3e-bc03-49ad-840f-5853d20e654d";
  whereClause[Op.and] = Sequelize.literal(`"Feature"."locationIds" @> ARRAY['${effectiveLocationId}'::varchar]`);

  try {
    let features = await Feature.findAll({
      where: whereClause,
      order: [["price", "ASC"]],
    });

    // Fetch locations for each feature
    const featuresWithLocations = await Promise.all(
      features.map(async (feature) => {
        let locations: Location[] = [];
        
        if (feature.locationIds && feature.locationIds.length > 0) {
          locations = await Location.findAll({
            where: {
              id: feature.locationIds,
            },
          });
        }

        return {
          ...feature.toJSON(),
          locations,
        };
      }),
    );

    logger.info(`Retrieved ${features.length} features`);

    return featuresWithLocations;
  } catch (error) {
    logger.error("Error fetching features:", error);
    throw error;
  }
};

/**
 * Get a single feature by ID
 * @param id - Feature ID
 * @returns Feature with associated locations
 */
export const getFeatureById = async (id: string) => {
  try {
    const feature = await Feature.findByPk(id);

    if (!feature) {
      return null;
    }

    let locations: Location[] = [];
    
    if (feature.locationIds && feature.locationIds.length > 0) {
      locations = await Location.findAll({
        where: {
          id: feature.locationIds,
        },
      });
    }

    logger.info(`Retrieved feature with ID: ${id}`);

    return {
      ...feature.toJSON(),
      locations,
    };
  } catch (error) {
    logger.error(`Error fetching feature with ID ${id}:`, error);
    throw error;
  }
};

/**
 * Get features by subscription tier
 * @param tier - Subscription tier
 * @returns Array of features for the specified tier
 */
export const getFeaturesByTier = async (tier: SubscriptionTier) => {
  try {
    const features = await Feature.findAll({
      where: {
        tier,
        isActive: true,
      },
      order: [["price", "ASC"]],
    });

    const featuresWithLocations = await Promise.all(
      features.map(async (feature) => {
        let locations: Location[] = [];
        
        if (feature.locationIds && feature.locationIds.length > 0) {
          locations = await Location.findAll({
            where: {
              id: feature.locationIds,
            },
          });
        }

        return {
          ...feature.toJSON(),
          locations,
        };
      }),
    );

    logger.info(`Retrieved ${features.length} features for tier: ${tier}`);

    return featuresWithLocations;
  } catch (error) {
    logger.error(`Error fetching features for tier ${tier}:`, error);
    throw error;
  }
};