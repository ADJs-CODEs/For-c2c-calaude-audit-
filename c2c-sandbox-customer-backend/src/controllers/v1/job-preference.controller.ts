import { Request, Response } from "express";
import { sanitizeUserResponse } from "../../utils/helpers";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import { handleGetJobPreference, handleUpdateJobPreference, handleCreateOrUpdateJobPreference, handleGetAllJobPreferences, handleGetJobPreferenceHistory, handleDeleteJobPreferenceHistory, handleDuplicateJobPreferenceHistory } from "../../services/job-preference.service";
import { IJobPreferenceQuery } from "../../types/job-preference.types";
import { sendStandardSlackNotification, getEnvironmentFromHost } from "../../utils/slack-helpers";
import { SlackChannel } from "../../utils/enum";
import { SlackNode, SlackProvider, SlackSeverity, SlackEventType } from "../../utils/enum";
import { Profile } from "../../models/v1/profile.model";

const logger = getServiceLogger("job-preference-controller");

// 1. Get Job Preference (Primary or Secondary)
export const getJobPreference = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const profileType = (req.params.profileType || 'primary') as 'primary' | 'secondary';
    const query: IJobPreferenceQuery = req.query;

    // Create profile if it doesn't exist
    let profile = await Profile.findOne({
      where: {
        userId: user.id,
        name: profileType,
      },
    });

    if (!profile) {
      profile = await Profile.create({
        userId: user.id,
        name: profileType,
        isActive: true,
      });
      
      logger.info(`Created new ${profileType} profile for user: ${user.id}`);
    }

    const jobPreference = await handleGetJobPreference(user.id, profileType, query);

    res.apiSuccess(
      { jobPreference },
      `${profileType} job preference retrieved successfully`,
      200,
    );

    logger.info(`${profileType} job preference fetched for user: ${user.id}`);
  },
);

// 2. Update Job Preference (Primary or Secondary)
export const updateJobPreference = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const profileType = (req.params.profileType || 'primary') as 'primary' | 'secondary';
    const updateData = req.body?.profile || req.body;
    const query: IJobPreferenceQuery = req.body?.params || req.query;
    const host = req.headers.host || req.headers.origin || "localhost";

    const updatedJobPreference = await handleUpdateJobPreference(
      user.id,
      profileType,
      updateData,
      query,
      host,
    );

    // Send Slack notification
    setImmediate(async () => {
      try {
        await sendStandardSlackNotification({
          node: SlackNode.USER_MANAGEMENT,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: `${profileType} job preference updated: ${user.email}`,
          type: SlackEventType.JOB_PREFERENCE_UPDATE,
          body: `${profileType.toUpperCase()} job preference updated successfully.
User: ${user.firstName} ${user.lastName} (${user.email})
Profile Type: ${profileType}
Updated Fields: ${Object.keys(updateData).join(', ')}`,
          teamMentions: "CSM",
          channel: SlackChannel.TOWN_CRIER,
        });
        logger.info(`✅ Slack notification sent for ${profileType} job preference update: ${user.email}`);
      } catch (error: any) {
        logger.error(`❌ Failed to send Slack notification: ${error.message}`);
      }
    });

    res.apiSuccess(
      { jobPreference: updatedJobPreference },
      `${profileType} job preference updated successfully`,
      200,
    );

    logger.info(`${profileType} job preference updated for user: ${user.id}`);
  },
);

// 3. Create or Update Job Preference (Primary or Secondary) - Full Data
export const createOrUpdateJobPreference = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const profileType = (req.params.profileType || 'primary') as 'primary' | 'secondary';
    const jobPreferenceData = req.body?.profile || req.body;
    const host = req.headers.host || req.headers.origin || "localhost";

    const result = await handleCreateOrUpdateJobPreference(
      user.id,
      profileType,
      jobPreferenceData,
      host,
    );

    // Send Slack notification
    setImmediate(async () => {
      try {
        await sendStandardSlackNotification({
          node: SlackNode.USER_MANAGEMENT,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: `${profileType} job preference ${result.profile.isNewRecord ? 'created' : 'updated'}: ${user.email}`,
          type: SlackEventType.JOB_PREFERENCE_UPDATE,
          body: `${profileType.toUpperCase()} job preference ${result.profile.isNewRecord ? 'created' : 'updated'} successfully.
User: ${user.firstName} ${user.lastName} (${user.email})
Profile Type: ${profileType}
Status: ${result.profile.isNewRecord ? 'Created' : 'Updated'}
Updated Fields: ${Object.keys(jobPreferenceData).join(', ')}`,
          teamMentions: "CSM",
          channel: SlackChannel.TOWN_CRIER,
        });
        logger.info(`✅ Slack notification sent for ${profileType} job preference ${result.profile.isNewRecord ? 'creation' : 'update'}: ${user.email}`);
      } catch (error: any) {
        logger.error(`❌ Failed to send Slack notification: ${error.message}`);
      }
    });

    res.apiSuccess(
      result,
      result.message,
      200,
    );

    logger.info(`${profileType} job preference ${result.profile.isNewRecord ? 'created' : 'updated'} for user: ${user.id}`);
  },
);

// 4. Get Job Preference History
export const getJobPreferenceHistory = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const profileType = req.query.profileType as 'primary' | 'secondary' | undefined;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));

    const result = await handleGetJobPreferenceHistory(user.id, profileType, page, limit);

    res.apiSuccess(
      result,
      "Job preference history retrieved successfully",
      200,
    );

    logger.info(`Job preference history fetched for user: ${user.id}`);
  },
);

// 6. Delete a preference history record
export const deleteJobPreferenceHistory = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const { historyId } = req.params;
    const host = req.headers.host || req.headers.origin as string || "localhost";
    const location = getEnvironmentFromHost(host);

    if (!historyId) {
      throw new ErrorHandler("History ID is required", 400);
    }

    await handleDeleteJobPreferenceHistory(user.id, historyId);

    setImmediate(async () => {
      try {
        await sendStandardSlackNotification({
          node: SlackNode.USER_MANAGEMENT,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: `Preference history deleted: ${user.email}`,
          type: SlackEventType.JOB_PREFERENCE_UPDATE,
          location,
          host,
          body: `Job preference history record deleted.
User: ${user.firstName} ${user.lastName} (${user.email})
History ID: ${historyId}`,
          teamMentions: "CSM",
          channel: SlackChannel.TOWN_CRIER,
        });
        logger.info(`✅ Slack notification sent for preference history deletion: ${user.email}`);
      } catch (error: any) {
        logger.error(`❌ Failed to send Slack notification: ${error.message}`);
      }
    });

    res.apiSuccess(
      null,
      "Preference history record deleted successfully",
      200,
    );

    logger.info(`Preference history ${historyId} deleted by user: ${user.id}`);
  },
);

// 7. Duplicate (restore) a preference history snapshot onto the active profile
export const duplicateJobPreferenceHistory = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const { historyId } = req.params;
    const host = req.headers.host || req.headers.origin as string || "localhost";
    const location = getEnvironmentFromHost(host);

    if (!historyId) {
      throw new ErrorHandler("History ID is required", 400);
    }

    const restoredProfile = await handleDuplicateJobPreferenceHistory(user.id, historyId);

    setImmediate(async () => {
      try {
        await sendStandardSlackNotification({
          node: SlackNode.USER_MANAGEMENT,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: `Preference history restored: ${user.email}`,
          type: SlackEventType.JOB_PREFERENCE_UPDATE,
          location,
          host,
          body: `Job preference history snapshot restored to active profile.
User: ${user.firstName} ${user.lastName} (${user.email})
History ID: ${historyId}
Profile Type: ${restoredProfile.name}`,
          teamMentions: "CSM",
          channel: SlackChannel.TOWN_CRIER,
        });
        logger.info(`✅ Slack notification sent for preference history restore: ${user.email}`);
      } catch (error: any) {
        logger.error(`❌ Failed to send Slack notification: ${error.message}`);
      }
    });

    res.apiSuccess(
      { jobPreference: restoredProfile },
      "Preference history restored to active profile successfully",
      200,
    );

    logger.info(`Preference history ${historyId} duplicated/restored for user: ${user.id}`);
  },
);

// 5. Get All Job Preferences (Primary and Secondary)
export const getAllJobPreferences = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;

    const allPreferences = await handleGetAllJobPreferences(user.id);

    res.apiSuccess(
      { preferences: allPreferences },
      "All job preferences retrieved successfully",
      200,
    );

    logger.info(`All job preferences fetched for user: ${user.id}`);
  },
);
