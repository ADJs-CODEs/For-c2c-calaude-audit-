import { Op } from "sequelize";
import { User } from "../models/v1/user.model";
import { Profile } from "../models/v1/profile.model";
// import { Credentials } from "../models/v1/credentials.model";
import { UserPreferenceHistory } from "../models/v1/user-preference-history.model";
import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { IJobPreferenceQuery } from "../types/job-preference.types";
import { UserProgressProcessor, progressValues } from "../utils/user-progress-processor";
import { setCachedUser } from "./cache/user.cache.service";

const logger = getServiceLogger("job-preference-service");

/**
 * Get job preference for a user based on profile type and query parameters
 */
export const handleGetJobPreference = async (
  userId: string,
  profileType: 'primary' | 'secondary',
  query: IJobPreferenceQuery,
): Promise<any> => {
  // Find user with specific profile type
  const profile = await Profile.findOne({
    where: {
      userId,
      name: profileType,
    },
  });

  if (!profile) {
    throw new ErrorHandler(`${profileType} profile not found`, 404);
  }

  const user = await User.findByPk(userId);

  if (!user) {
    throw new ErrorHandler("User not found", 404);
  }

  // Return ALL fields from profile database - no manual field selection
  const fullProfile = profile.get();
  
  // Always include user country as well
  fullProfile.country = user.country;
  
  return fullProfile;
};

/**
 * Get all job preferences for a user (primary and secondary)
 */
export const handleGetAllJobPreferences = async (
  userId: string,
): Promise<any> => {
  // Find user
  const user = await User.findByPk(userId);

  if (!user) {
    throw new ErrorHandler("User not found", 404);
  }

  // Find all profiles for the user
  const profiles = await Profile.findAll({
    where: {
      userId,
    },
    order: [['name', 'ASC']],
  });

  const result: any = {};

  // Initialize both profiles
  result.primary = null;
  result.secondary = null;

  // Populate profiles with ALL database fields
  for (const profile of profiles) {
    const fullProfile = profile.get();
    // Add user country
    fullProfile.country = user.country;
    result[profile.name] = fullProfile;
  }

  return result;
};

/**
 * Update job preference for a user based on profile type and query parameters
 */
export const handleUpdateJobPreference = async (
  userId: string,
  profileType: 'primary' | 'secondary',
  updateData: any,
  query: IJobPreferenceQuery,
  host: string,
): Promise<any> => {
  // Find or create profile for the user
  let profile = await Profile.findOne({
    where: {
      userId,
      name: profileType,
    },
  });

  if (!profile) {
    // Initialize an empty profile shell if it doesn't exist to allow safe mapping
    profile = await Profile.create({
      userId,
      name: profileType,
    });
    
    logger.info(`Initialized empty ${profileType} profile shell for user: ${userId}`);
  }

  // Handle step mapping for all profiles (Newly initialized OR Existing)
  let updatedSteps: string[] = [];

  if (query.step01) {
    const {
      role,
      courseOfStudy,
      roleTitlesInclude,
      roleTitlesExclude,
      keywordsWithinTitlesInclude,
      keywordsWithinTitlesExclude,
      country,
      statesInclude,
      statesExclude,
      citiesInclude,
      citiesExclude,
    } = updateData;

    if (role !== undefined) profile.role = role;
    if (courseOfStudy !== undefined) profile.courseOfStudy = courseOfStudy;
    if (roleTitlesInclude !== undefined) profile.titles = roleTitlesInclude;
    if (roleTitlesExclude !== undefined) profile.titlesExcluded = roleTitlesExclude;
    if (keywordsWithinTitlesInclude !== undefined) profile.keywords = keywordsWithinTitlesInclude;
    if (keywordsWithinTitlesExclude !== undefined) profile.keywordsExcluded = keywordsWithinTitlesExclude;

    if (country !== undefined) {
      profile.country = typeof country === 'object' && country !== null ? country.value : country;
    }
    
    if (statesInclude !== undefined) {
      profile.state = (statesInclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }

    if (statesExclude !== undefined) {
      profile.stateExcluded = (statesExclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }

    if (citiesInclude !== undefined) {
      profile.city = (citiesInclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }

    if (citiesExclude !== undefined) {
      profile.cityExcluded = (citiesExclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    updatedSteps.push('01');
  }

  if (query.step02 || query.step03) {
    const {
      jobTypesInclude,
      jobTypesExclude,
      minSalary,
      maxSalary,
      classificationsIncluded,
      classificationsExcluded,
      industriesIncluded,
      industriesExcluded,
      advertisers,
      advertisersInclude,
      advertisersExcluded,
      advertisersExclude,
      workingRight,
    } = updateData;

    if (jobTypesInclude !== undefined) profile.jobTypes = jobTypesInclude;
    if (minSalary !== undefined) profile.minSalary = minSalary.value ?? minSalary;
    if (maxSalary !== undefined) profile.maxSalary = maxSalary.value ?? maxSalary;

    if (classificationsIncluded !== undefined) profile.classifications = classificationsIncluded?.values ? classificationsIncluded.values() : classificationsIncluded;
    if (classificationsExcluded !== undefined) profile.classificationsExcluded = classificationsExcluded?.values ? classificationsExcluded.values() : classificationsExcluded;

    // Save to BOTH field pairs for full backward compatibility (all 4 database columns)
    if (advertisers !== undefined) {
      profile.advertisers = advertisers;
      profile.advertisersInclude = advertisers;
    }
    if (advertisersInclude !== undefined) {
      profile.advertisers = advertisersInclude;
      profile.advertisersInclude = advertisersInclude;
    }
    if (advertisersExcluded !== undefined) {
      profile.advertisersExcluded = advertisersExcluded;
      profile.advertisersExclude = advertisersExcluded;
    }
    if (advertisersExclude !== undefined) {
      profile.advertisersExcluded = advertisersExclude;
      profile.advertisersExclude = advertisersExclude;
    }

    if (industriesIncluded !== undefined) profile.industriesInclude = industriesIncluded;
    if (industriesExcluded !== undefined) profile.industriesExclude = industriesExcluded;

    if (workingRight !== undefined) profile.workingRight = workingRight;
    
    if (query.step02) updatedSteps.push('02');
    if (query.step03) updatedSteps.push('03');
  }

  if (query.step04) {
    const {
      isResumeVariationDeveloped,
      isAiForCriteriaSelectionAllowed,
    } = updateData;

    if (isResumeVariationDeveloped !== undefined) {
      profile.isResumeVariationDeveloped = isResumeVariationDeveloped;
    }
    if (isAiForCriteriaSelectionAllowed !== undefined) {
      profile.isAiForCriteriaSelectionAllowed = isAiForCriteriaSelectionAllowed;
    }
    updatedSteps.push('04');
  }

  if (query.step05) {
    const {
      questions,
      maritalStatus,
      disabilityStatus,
      dateOfBirth,
      veteran,
      taxIdentificationNumber,
      socialSecurityNumber,
      body,
      bodyExcluded,
      coverletterIncluded,
      roleKeywordExclusive,
      additionalComments,
      aggregators,
    } = updateData;

    if (questions !== undefined) profile.questions = questions;
    if (maritalStatus !== undefined) profile.maritalStatus = maritalStatus;
    if (disabilityStatus !== undefined) profile.disabilityStatus = disabilityStatus;
    if (dateOfBirth !== undefined) profile.dateOfBirth = dateOfBirth;
    if (veteran !== undefined) profile.veteran = veteran;
    if (taxIdentificationNumber !== undefined) profile.taxIdentificationNumber = taxIdentificationNumber;
    if (socialSecurityNumber !== undefined) profile.socialSecurityNumber = socialSecurityNumber;

    if (body !== undefined) profile.body = body;
    if (bodyExcluded !== undefined) profile.bodyExcluded = bodyExcluded;
    if (coverletterIncluded !== undefined) profile.coverletterIncluded = coverletterIncluded;
    if (roleKeywordExclusive !== undefined) profile.roleKeywordExclusive = roleKeywordExclusive;
    if (additionalComments !== undefined) profile.additionalComments = additionalComments;
    if (aggregators !== undefined) profile.aggregators = aggregators;
    updatedSteps.push('05');
  }

  // If NO step parameters provided - update ALL fields directly
  if (updatedSteps.length === 0) {
    // Direct full update - apply all fields from request body
    // Handle country field conversion if it's an object
    if (updateData.country && typeof updateData.country === 'object' && updateData.country !== null) {
      updateData.country = updateData.country.value;
    }
    
    // Process statesInclude - extract values from objects
    if (updateData.statesInclude) {
      updateData.state = (updateData.statesInclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    // Process statesExclude - handle both arrays of objects and arrays of strings
    if (updateData.statesExclude) {
      updateData.stateExcluded = (updateData.statesExclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    // Process citiesInclude - extract values from objects
    if (updateData.citiesInclude) {
      updateData.city = (updateData.citiesInclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    // Process citiesExclude - handle both arrays of objects and arrays of strings
    if (updateData.citiesExclude) {
      updateData.cityExcluded = (updateData.citiesExclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }

    // Process classifications - handle array objects with id/name format
    if (updateData.classifications) {
      updateData.classifications = (updateData.classifications as any[] | undefined)?.map(
        (item: any) => typeof item === 'object' && item !== null ? item : item
      );
    }

    // Process industries - handle array objects with id/name format
    if (updateData.industries) {
      updateData.industriesInclude = (updateData.industries as any[] | undefined)?.map(
        (item: any) => typeof item === 'object' && item !== null ? item : item
      );
    }

    // Process jobTypesExcluded - handle array objects with label/value format
    if (updateData.jobTypesExcluded) {
      updateData.jobTypesExcluded = (updateData.jobTypesExcluded as any[] | undefined)?.map(
        (item: any) => typeof item === 'object' && item !== null ? item.value : item
      );
    }

    // Process industriesExcluded - handle array objects format and map to database column
    if (updateData.industriesExcluded !== undefined) {
      updateData.industriesExcluded = (updateData.industriesExcluded as any[] | undefined)?.map(
        (item: any) => typeof item === 'object' && item !== null ? item : item
      );
      // Map frontend field name to actual database column name
      updateData.industriesExclude = updateData.industriesExcluded;
    }

    // Sync ALL 4 advertiser fields for full backward compatibility when doing full update
    if (updateData.advertisers !== undefined) {
      updateData.advertisers = updateData.advertisers;
      updateData.advertisersInclude = updateData.advertisers;
    }
    if (updateData.advertisersInclude !== undefined) {
      updateData.advertisers = updateData.advertisersInclude;
      updateData.advertisersInclude = updateData.advertisersInclude;
    }
    if (updateData.advertisersExcluded !== undefined) {
      updateData.advertisersExcluded = updateData.advertisersExcluded;
      updateData.advertisersExclude = updateData.advertisersExcluded;
    }
    if (updateData.advertisersExclude !== undefined) {
      updateData.advertisersExcluded = updateData.advertisersExclude;
      updateData.advertisersExclude = updateData.advertisersExclude;
    }

    // Process advertisers fields - handle array objects format
    if (updateData.advertisersInclude) {
      updateData.advertisersInclude = (updateData.advertisersInclude as any[] | undefined)?.map(
        (item: any) => typeof item === 'object' && item !== null ? item : item
      );
    }
    if (updateData.advertisers) {
      updateData.advertisers = (updateData.advertisers as any[] | undefined)?.map(
        (item: any) => typeof item === 'object' && item !== null ? item : item
      );
    }
    if (updateData.advertisersExcluded) {
      updateData.advertisersExcluded = (updateData.advertisersExcluded as any[] | undefined)?.map(
        (item: any) => typeof item === 'object' && item !== null ? item : item
      );
    }
    if (updateData.advertisersExclude) {
      updateData.advertisersExclude = (updateData.advertisersExclude as any[] | undefined)?.map(
        (item: any) => typeof item === 'object' && item !== null ? item : item
      );
    }

    // Apply ALL provided fields
    Object.assign(profile, updateData);
    updatedSteps.push('full');
  }

  await profile.save();

  // Update user progress to PREFERENCE_UPDATED if not already at a higher milestone
  setImmediate(async () => {
    try {
      const user = await User.findByPk(userId);
      if (user) {
        const currentProgress = user.progress;
        const validProgressOrder = Object.values(progressValues);
        const prefUpdatedIndex = validProgressOrder.indexOf(progressValues.PREFERENCE_UPDATED);
        const currentProgressIndex = validProgressOrder.indexOf(currentProgress as any);
        
        // Only update if current progress is lower than PREFERENCE_UPDATED
        if (currentProgressIndex < prefUpdatedIndex || currentProgressIndex === -1) {
          await user.update({ progress: progressValues.PREFERENCE_UPDATED });
          await setCachedUser(userId, user);
          logger.info(`User progress updated to PREFERENCE_UPDATED for user: ${userId}`);
        }
      }
    } catch (err: any) {
      logger.error(`Failed to update user progress to PREFERENCE_UPDATED for user: ${userId}: ${err.message}`);
    }
  });

  // Sync courseOfStudy → seekExternalCredentials.Craft in background
  // const incomingCourseOfStudy = updateData.role;
  // logger.info(`[Craft sync] courseOfStudy value: ${JSON.stringify(incomingCourseOfStudy)}, userId: ${userId}`);
  // if (incomingCourseOfStudy !== undefined) {
  //   setImmediate(async () => {
  //     try {
  //       logger.info(`[Craft sync] setImmediate fired for user: ${userId}`);
  //       const credentials = await Credentials.findOne({ where: { clientId: userId } });
  //       logger.info(`[Craft sync] credentials found: ${credentials ? credentials.id : 'null'}`);
  //       if (credentials) {
  //         const existing = (credentials.seekExternalCredentials as Record<string, unknown>) || {};
  //         credentials.seekExternalCredentials = { ...existing, Craft: incomingCourseOfStudy };
  //         await credentials.save();
  //         logger.info(`[Craft sync] Updated Craft="${incomingCourseOfStudy}" in seekExternalCredentials for user: ${userId}`);
  //       } else {
  //         await Credentials.create({
  //           clientId: userId,
  //           seekExternalCredentials: { Craft: incomingCourseOfStudy },
  //         });
  //         logger.info(`[Craft sync] Created credentials with Craft="${incomingCourseOfStudy}" for user: ${userId}`);
  //       }
  //     } catch (err: any) {
  //       logger.error(`[Craft sync] Failed for user ${userId}: ${err.message}`, err);
  //     }
  //   });
  // }

  // Save history record in background without blocking response
  setImmediate(async () => {
    try {
      await UserPreferenceHistory.create({
        userId,
        profileId: profile.id,
        profileType,
        updatedFields: updatedSteps,
        updateSource: 'user_update',
        preferenceSnapshot: profile.get()
      });
      logger.debug(`Preference history saved for user: ${userId}, profile: ${profileType}`);
    } catch (historyError) {
      logger.error(`Failed to save preference history: ${historyError}`);
    }
  });
  
  logger.info(`${profileType} job preference ${updatedSteps.includes('full') ? 'FULL UPDATE' : `steps [${updatedSteps.join(', ')}]`} updated for user: ${userId}`);

  // Return ALL fields from profile after update
  const updatedProfile = profile.get();
  
  return {
    success: true,
    message: `${profileType} job preference updated successfully`,
    profile: updatedProfile,
  };
};

/**
 * Create or update job preference for a user (primary or secondary)
 */
export const handleCreateOrUpdateJobPreference = async (
  userId: string,
  profileType: 'primary' | 'secondary',
  jobPreferenceData: any,
  host: string,
): Promise<any> => {
  // Find or create profile for the user
  let profile = await Profile.findOne({
    where: {
      userId,
      name: profileType,
    },
  });

  if (!profile) {
    // Create new profile
    // Handle country field conversion if it's an object
    const processedData = { ...jobPreferenceData };
    if (processedData.country && typeof processedData.country === 'object' && processedData.country !== null) {
      processedData.country = processedData.country.value;
    }
    
    // Process statesInclude - extract values from objects
    if (processedData.statesInclude) {
      processedData.state = (processedData.statesInclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    // Process statesExclude - handle both arrays of objects and arrays of strings
    if (processedData.statesExclude) {
      processedData.stateExcluded = (processedData.statesExclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    // Process citiesInclude - extract values from objects
    if (processedData.citiesInclude) {
      processedData.city = (processedData.citiesInclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    // Process citiesExclude - handle both arrays of objects and arrays of strings
    if (processedData.citiesExclude) {
      processedData.cityExcluded = (processedData.citiesExclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    profile = await Profile.create({
      userId,
      name: profileType,
      ...processedData,
      isActive: true,
    });
    
    logger.info(`Created new ${profileType} profile for user: ${userId}`);
  } else {
    // Update existing profile with all data
    // Handle country field conversion if it's an object
    if (jobPreferenceData.country && typeof jobPreferenceData.country === 'object' && jobPreferenceData.country !== null) {
      jobPreferenceData.country = jobPreferenceData.country.value;
    }
    
    // Process statesInclude - extract values from objects
    if (jobPreferenceData.statesInclude) {
      jobPreferenceData.state = (jobPreferenceData.statesInclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    // Process statesExclude - handle both arrays of objects and arrays of strings
    if (jobPreferenceData.statesExclude) {
      jobPreferenceData.stateExcluded = (jobPreferenceData.statesExclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    // Process citiesInclude - extract values from objects
    if (jobPreferenceData.citiesInclude) {
      jobPreferenceData.city = (jobPreferenceData.citiesInclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    // Process citiesExclude - handle both arrays of objects and arrays of strings
    if (jobPreferenceData.citiesExclude) {
      jobPreferenceData.cityExcluded = (jobPreferenceData.citiesExclude as any[] | undefined)?.map(
        (option: any) => typeof option === 'object' && option !== null ? option.value : option
      ) || [];
    }
    
    Object.assign(profile, jobPreferenceData);
    await profile.save();

    logger.info(`Updated ${profileType} profile for user: ${userId}`);
  }

  // Update user progress to PREFERENCE_UPDATED if not already at a higher milestone
  setImmediate(async () => {
    try {
      const user = await User.findByPk(userId);
      if (user) {
        const currentProgress = user.progress;
        const validProgressOrder = Object.values(progressValues);
        const prefUpdatedIndex = validProgressOrder.indexOf(progressValues.PREFERENCE_UPDATED);
        const currentProgressIndex = validProgressOrder.indexOf(currentProgress as any);
        
        // Only update if current progress is lower than PREFERENCE_UPDATED
        if (currentProgressIndex < prefUpdatedIndex || currentProgressIndex === -1) {
          await user.update({ progress: progressValues.PREFERENCE_UPDATED });
          await setCachedUser(userId, user);
          logger.info(`User progress updated to PREFERENCE_UPDATED for user: ${userId}`);
        }
      }
    } catch (err: any) {
      logger.error(`Failed to update user progress to PREFERENCE_UPDATED for user: ${userId}: ${err.message}`);
    }
  });

  // Save history record for both create and update operations
  setImmediate(async () => {
    try {
      await UserPreferenceHistory.create({
        userId,
        profileId: profile.id,
        profileType,
        updatedFields: ['full'],
        updateSource: profile.isNewRecord ? 'create' : 'system_update',
        preferenceSnapshot: profile.get()
      });
      logger.debug(`Preference history saved for user: ${userId}, profile: ${profileType}`);
    } catch (historyError) {
      logger.error(`Failed to save preference history: ${historyError}`);
    }
  });

  return {
    success: true,
    message: `${profileType} job preference ${profile.isNewRecord ? 'created' : 'updated'} successfully`,
    profile: {
      id: profile.id,
      name: profile.name,
      role: profile.role,
      titles: profile.titles,
      titlesExcluded: profile.titlesExcluded,
      keywords: profile.keywords,
      keywordsExcluded: profile.keywordsExcluded,
      country: profile.country,
      state: profile.state,
      stateExcluded: profile.stateExcluded,
      city: profile.city,
      cityExcluded: profile.cityExcluded,
      jobTypes: profile.jobTypes,
      minSalary: profile.minSalary,
      maxSalary: profile.maxSalary,
      classifications: profile.classifications,
      classificationsExcluded: profile.classificationsExcluded,
      workingRight: profile.workingRight,
      aggregators: profile.aggregators,
      isActive: profile.isActive,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    },
  };
};

/**
 * Get paginated job-preference history for a user, optionally filtered by profile type
 */
export const handleGetJobPreferenceHistory = async (
  userId: string,
  profileType?: 'primary' | 'secondary',
  page: number = 1,
  limit: number = 20,
): Promise<{ history: UserPreferenceHistory[]; total: number; page: number; totalPages: number }> => {
  const where: Record<string, any> = { userId };
  if (profileType) {
    where.profileType = profileType;
  }

  const offset = (page - 1) * limit;

  const { count, rows } = await UserPreferenceHistory.findAndCountAll({
    where,
    order: [['createdAt', 'DESC']],
    limit,
    offset,
  });

  return {
    history: rows,
    total: count,
    page,
    totalPages: Math.ceil(count / limit),
  };
};

// Fields that must never be overwritten when restoring a snapshot
const PROTECTED_PROFILE_FIELDS = new Set([
  'id', 'userId', 'name', 'planId',
  'isActive', 'isSuspended', 'isApproved',
  'aggregatorLinks', 'createdAt', 'updatedAt',
]);

/**
 * Delete a single preference history record (must belong to the requesting user)
 */
export const handleDeleteJobPreferenceHistory = async (
  userId: string,
  historyId: string,
): Promise<void> => {
  const record = await UserPreferenceHistory.findByPk(historyId);

  if (!record) {
    throw new ErrorHandler("Preference history record not found", 404);
  }

  if (record.userId !== userId) {
    throw new ErrorHandler("Unauthorized to delete this record", 403);
  }

  await record.destroy();
  logger.info(`Preference history record ${historyId} deleted by user: ${userId}`);
};

/**
 * Restore a preference history snapshot onto the active profile.
 * Creates a new history entry to record the restoration.
 */
export const handleDuplicateJobPreferenceHistory = async (
  userId: string,
  historyId: string,
): Promise<any> => {
  const record = await UserPreferenceHistory.findByPk(historyId);

  if (!record) {
    throw new ErrorHandler("Preference history record not found", 404);
  }

  if (record.userId !== userId) {
    throw new ErrorHandler("Unauthorized to access this record", 403);
  }

  const profile = await Profile.findOne({
    where: { userId, name: record.profileType },
  });

  if (!profile) {
    throw new ErrorHandler(`${record.profileType} profile not found`, 404);
  }

  // Strip system/identity fields from the snapshot before applying
  const restoredFields: string[] = [];
  const updatePayload: Record<string, any> = {};

  for (const [key, value] of Object.entries(record.preferenceSnapshot)) {
    if (!PROTECTED_PROFILE_FIELDS.has(key)) {
      updatePayload[key] = value;
      restoredFields.push(key);
    }
  }

  await profile.update(updatePayload);

  // Record this restoration as a new history entry
  setImmediate(async () => {
    try {
      await UserPreferenceHistory.create({
        userId,
        profileId: profile.id,
        profileType: record.profileType,
        updateSource: 'history_restore',
        updatedFields: restoredFields,
        preferenceSnapshot: profile.get({ plain: true }),
      });
      logger.debug(`History restore snapshot saved for user: ${userId}, profile: ${record.profileType}`);
    } catch (err: any) {
      logger.error(`Failed to save history restore snapshot: ${err.message}`);
    }
  });

  logger.info(`Preference history ${historyId} restored to ${record.profileType} profile for user: ${userId}`);

  return profile.get({ plain: true });
};
