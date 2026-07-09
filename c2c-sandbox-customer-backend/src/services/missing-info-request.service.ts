import { MissingInfoRequest } from "../models/v1/missing-info-request.model";
import { Profile } from "../models/v1/profile.model";
import { User } from "../models/v1/user.model";
import { missingInfoConfig, MissingInfoType } from "../utils/missingInfoConfig";
import ErrorHandler from "../utils/errorHandler";
import { getServiceLogger } from "../utils/createLogger";
import { sendStandardSlackNotification } from "../utils/slack-helpers";
import { sendMissingInfoUpdatedAdminEmail, sendMissingInfoUpdatedClientEmail } from "./email.service";
import { SlackNode, SlackProvider, SlackSeverity, SlackEventType, SlackChannel } from "../utils/enum";

const logger = getServiceLogger("missing-info-request-service");

export const handleGetMissingInfoRequest = async (
  requestId: string,
  authenticatedUserId: string,
): Promise<object> => {
  const request = await MissingInfoRequest.findByPk(requestId, {
    include: [
      {
        model: User,
        as: "targetUser",
        attributes: ["id", "firstName", "middleName", "lastName", "email"],
      },
    ],
  });

  if (!request) {
    throw new ErrorHandler("Request not found", 404);
  }

  if (request.targetUserId !== authenticatedUserId) {
    throw new ErrorHandler("Forbidden", 403);
  }

  const type = request.missingInfoType as MissingInfoType;
  const config = missingInfoConfig[type];

  if (!config) {
    throw new ErrorHandler("Invalid missing info type", 400);
  }

  const client = request.targetUser as User;
  const userFullname = `${client.firstName} ${client.middleName} ${client.lastName}`

  logger.info(`Missing info request ${requestId} fetched for user: ${authenticatedUserId}`);

  return {
    requestId: request.id,
    missingInfoType: request.missingInfoType,
    missingInfoUrl: request.missingInfoUrl,
    requestedAt: request.requestedAt,
    jobURL: request.jobURL,
    config,
    client: {
      name: userFullname,
      email: client.email,
    },
  };
};

export const handleUpdateMissingInfoRequest = async (
  requestId: string,
  authenticatedUserId: string,
  value: unknown,
): Promise<void> => {
  const request = await MissingInfoRequest.findByPk(requestId, {
    include: [
      {
        model: User,
        as: "targetUser",
        attributes: ["id", "firstName", "middleName", "lastName", "email"],
      },
    ],
  });

  if (!request) {
    throw new ErrorHandler("Missing info request not found", 404);
  }

  if (request.targetUserId !== authenticatedUserId) {
    throw new ErrorHandler("Forbidden", 403);
  }

  const type = request.missingInfoType as MissingInfoType;
  const config = missingInfoConfig[type];

  if (!config) {
    throw new ErrorHandler("Invalid missing info type", 400);
  }

  const normalizedValue = typeof value === "string" ? value : JSON.stringify(value);

  const profile = await Profile.findOne({
    where: { userId: authenticatedUserId, name: "primary" },
  });

  if (!profile) {
    throw new ErrorHandler("Profile not found", 404);
  }

  if (config.profileField === "questions") {
    const existing = (profile.questions as any[]) || [];
    profile.questions = [
      ...existing,
      { question: "Custom question", answer: normalizedValue, private: false },
    ];
  } else if (config.profileField === "locations") {
    // locations is an ARRAY type — wrap the string value in an array
    (profile as any).locations = [normalizedValue];
  } else {
    (profile as any)[config.profileField] = normalizedValue;
  }

  await profile.save();

  const client = request.targetUser as User;
  const clientName = [client.firstName, client.middleName, client.lastName].filter(Boolean).join(" ");
  const infoLabel = config.label;

  logger.info(`Missing info request ${requestId} fulfilled for user: ${authenticatedUserId}`);

  // Fire all notifications in background — do not block the response
  setImmediate(async () => {
    try {
      await sendStandardSlackNotification({
        node: SlackNode.MESSAGING,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: "System",
        type: SlackEventType.SYSTEM_NOTIFICATION,
        body: `MISSING INFORMATION UPDATED
Client: ${clientName} (Email: ${client.email})
Information Type: ${infoLabel}
Updated Value: ${normalizedValue}
Requested By: ${request.requestedById}
Immediate impact: Profile updated with missing information.`,
        channel: SlackChannel.CRY_WOLF,
        teamMentions: "CSM",
      });
    } catch (err: any) {
      logger.error(`[MissingInfo] Slack notification failed: ${err.message}`);
    }

    try {
      await sendMissingInfoUpdatedAdminEmail({
        clientName,
        clientEmail: client.email,
        infoType: infoLabel,
        updatedValue: normalizedValue,
        requestedById: request.requestedById,
      });
    } catch (err: any) {
      logger.error(`[MissingInfo] Admin email failed: ${err.message}`);
    }

    try {
      await sendMissingInfoUpdatedClientEmail({
        clientName,
        clientEmail: client.email,
        infoType: infoLabel,
      });
    } catch (err: any) {
      logger.error(`[MissingInfo] Client confirmation email failed: ${err.message}`);
    }
  });
};
