import { ClientAvailability } from "../models/v1/client-availability.model";
import { User } from "../models/v1/user.model";
import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { DayOfWeek, SessionType, SlackChannel, SlackEventType, SlackNode, SlackProvider, SlackSeverity } from "../utils/enum";
import { IClientAvailabilityCreate, IClientAvailabilityUpdate } from "../types/schedule.types";
import { SlackService } from "./slack.service";
import { getEnvironmentFromHost } from "../utils/slack-helpers";

const logger = getServiceLogger("client-availability-service");

/**
 * Validate time format (HH:MM)
 */
export const validateTimeFormat = (time: string): boolean => {
  const timeRegex = /^([0-1]?[0-9]|2[0-3]):([0-5][0-9])$/;
  return timeRegex.test(time);
};

/**
 * Validate that end time is after start time
 */
export const validateTimeRange = (startTime: string, endTime: string): void => {
  const [startHour, startMin] = startTime.split(":").map(Number);
  const [endHour, endMin] = endTime.split(":").map(Number);
  const startMinutes = startHour * 60 + startMin;
  const endMinutes = endHour * 60 + endMin;

  if (endMinutes <= startMinutes) {
    throw new ErrorHandler(
      `End time (${endTime}) must be after start time (${startTime})`,
      400,
    );
  }
};

/**
 * Create client availability
 */
export const handleCreateClientAvailability = async (
  availabilityData: IClientAvailabilityCreate,
  clientId: string,
  host: string,
): Promise<ClientAvailability> => {
  // Validate client
  if (!clientId) {
    throw new ErrorHandler("Invalid client ID format", 400);
  }

  const client = await User.findByPk(clientId);

  if (!client) {
    throw new ErrorHandler("Client not found", 404);
  }

// Validate session type
  const validSessionTypes = Object.values(SessionType);
  if (!validSessionTypes.includes(availabilityData.sessionType as SessionType)) {
    throw new ErrorHandler(
      `Invalid session type. Valid types are: ${validSessionTypes.join(", ")}`,
      400,
    );
  }

  // Validate time format
  if (!validateTimeFormat(availabilityData.startTime)) {
    throw new ErrorHandler(
      "Start time format must be HH:MM (e.g., '09:00', '14:30')",
      400,
    );
  }

  if (!validateTimeFormat(availabilityData.endTime)) {
    throw new ErrorHandler(
      "End time format must be HH:MM (e.g., '09:00', '14:30')",
      400,
    );
  }

  // Validate time range
  validateTimeRange(availabilityData.startTime, availabilityData.endTime);

// Create availability
  const availability = await ClientAvailability.create({
    date: availabilityData.date,
    timezone: availabilityData.timezone,
    startTime: availabilityData.startTime,
    endTime: availabilityData.endTime,
    sessionType: availabilityData.sessionType,
    notes: availabilityData.notes,
    clientId: clientId,
  });

  logger.info(`Client availability created: ${availability.id} for client: ${clientId}`);

  // Send Slack notification
  const location = getEnvironmentFromHost(host);

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Client availability created: ${client.email}`,
        type: SlackEventType.PROFILE_UPDATE,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: "CSM",
        body: `Client availability created successfully.
Client: ${client.firstName} ${client.lastName} (${client.email})
Availability ID: ${availability.id}
Date: ${availability.date.toDateString()}
Time: ${availability.startTime} - ${availability.endTime}
Timezone: ${availability.timezone}
Session Type: ${availability.sessionType}
Notes: ${availability.notes || "None"}`,
      });
      logger.info(`✅ Slack notification sent for client availability creation: ${client.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });

  return availability;
};

/**
 * Get client availability by ID
 */
export const handleGetClientAvailabilityById = async (
  availabilityId: string,
): Promise<ClientAvailability> => {
  if (!availabilityId) {
    throw new ErrorHandler("Invalid availability ID format", 400);
  }

  const availability = await ClientAvailability.findByPk(availabilityId, {
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  if (!availability) {
    throw new ErrorHandler("Availability not found", 404);
  }

  return availability;
};

/**
 * Get all availabilities for the authenticated client
 */
export const handleGetMyClientAvailabilities = async (
  clientId: string,
): Promise<ClientAvailability[]> => {
  if (!clientId) {
    throw new ErrorHandler("Invalid client ID format", 400);
  }

  const availabilities = await ClientAvailability.findAll({
    where: { clientId },
    order: [["createdAt", "DESC"]],
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  logger.info(`Retrieved ${availabilities.length} availabilities for client: ${clientId}`);

  return availabilities;
};

/**
 * Update client availability
 */
export const handleUpdateClientAvailability = async (
  availabilityId: string,
  updateData: IClientAvailabilityUpdate,
  clientId: string,
  host: string,
): Promise<ClientAvailability> => {
  // Validate client
  if (!clientId) {
    throw new ErrorHandler("Invalid client ID format", 400);
  }

  const client = await User.findByPk(clientId);

  if (!client) {
    throw new ErrorHandler("Client not found", 404);
  }

  // Find availability
  const availability = await ClientAvailability.findByPk(availabilityId);

  if (!availability) {
    throw new ErrorHandler("Availability not found", 404);
  }

  // Verify ownership
  if (availability.clientId !== clientId) {
    throw new ErrorHandler("You can only update your own availabilities", 403);
  }

// Validate session type if provided
  if (updateData.sessionType) {
    const validSessionTypes = Object.values(SessionType);
    if (!validSessionTypes.includes(updateData.sessionType as SessionType)) {
      throw new ErrorHandler(
        `Invalid session type. Valid types are: ${validSessionTypes.join(", ")}`,
        400,
      );
    }
  }

  // Validate time format if provided
  if (updateData.startTime && !validateTimeFormat(updateData.startTime)) {
    throw new ErrorHandler(
      "Start time format must be HH:MM (e.g., '09:00', '14:30')",
      400,
    );
  }

  if (updateData.endTime && !validateTimeFormat(updateData.endTime)) {
    throw new ErrorHandler(
      "End time format must be HH:MM (e.g., '09:00', '14:30')",
      400,
    );
  }

  // Validate time range if both provided
  const startTime = updateData.startTime || availability.startTime;
  const endTime = updateData.endTime || availability.endTime;
  validateTimeRange(startTime, endTime);

  // Track updated fields
  const updatedFields = Object.keys(updateData);

  // Update availability
  await availability.update({
    ...updateData,
  });

  logger.info(`Client availability updated: ${availabilityId} by client: ${clientId}`);

  // Send Slack notification
  const location = getEnvironmentFromHost(host);

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Client availability updated: ${client.email}`,
        type: SlackEventType.PROFILE_UPDATE,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: "CSM",
        body: `Client availability updated successfully.
Client: ${client.firstName} ${client.lastName} (${client.email})
Availability ID: ${availability.id}
Updated Fields: ${updatedFields.join(", ")}
Time: ${availability.startTime} - ${availability.endTime}
Timezone: ${availability.timezone}
Session Type: ${availability.sessionType}`,
      });
      logger.info(`✅ Slack notification sent for client availability update: ${client.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });

  return availability;
};

/**
 * Delete client availability (soft delete)
 */
export const handleDeleteClientAvailability = async (
  availabilityId: string,
  clientId: string,
  host: string,
): Promise<void> => {
  // Validate client
  if (!clientId) {
    throw new ErrorHandler("Invalid client ID format", 400);
  }

  const client = await User.findByPk(clientId);

  if (!client) {
    throw new ErrorHandler("Client not found", 404);
  }

  // Find availability
  const availability = await ClientAvailability.findByPk(availabilityId);

  if (!availability) {
    throw new ErrorHandler("Availability not found", 404);
  }

  // Verify ownership
  if (availability.clientId !== clientId) {
    throw new ErrorHandler("You can only delete your own availabilities", 403);
  }

// Store info before deletion
  const availabilityInfo = {
    id: availability.id,
    Date: new Date(availability.date).toDateString(),
    startTime: availability.startTime,
    endTime: availability.endTime,
    sessionType: availability.sessionType,
  };

  // Soft delete
  await availability.destroy();

  logger.info(`Client availability deleted: ${availabilityId} by client: ${clientId}`);

  // Send Slack notification
  const location = getEnvironmentFromHost(host);

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Client availability deleted: ${client.email}`,
        type: SlackEventType.PROFILE_UPDATE,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: "CSM",
        body: `Client availability deleted successfully.
Client: ${client.firstName} ${client.lastName} (${client.email})
Availability ID: ${availabilityInfo.id}
Date: ${availabilityInfo.Date}
Time: ${availabilityInfo.startTime} - ${availabilityInfo.endTime}
Session Type: ${availabilityInfo.sessionType}`,
      });
      logger.info(`✅ Slack notification sent for client availability deletion: ${client.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });
};

/**
 * Get all client availabilities (admin/coach function)
 */
export const handleGetAllClientAvailabilities = async (): Promise<ClientAvailability[]> => {
  const availabilities = await ClientAvailability.findAll({
    order: [["createdAt", "DESC"]],
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  logger.info(`Retrieved ${availabilities.length} total client availabilities`);

  return availabilities;
};

/**
 * Get client availabilities by client ID (for coaches/admins to view)
 */
export const handleGetClientAvailabilitiesByClientId = async (
  clientId: string,
): Promise<ClientAvailability[]> => {
  if (!clientId) {
    throw new ErrorHandler("Invalid client ID format", 400);
  }

  const client = await User.findByPk(clientId, {
    attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
  });

  if (!client) {
    throw new ErrorHandler("Client not found", 404);
  }

  const availabilities = await ClientAvailability.findAll({
    where: { clientId, isAvailable: true },
    order: [["createdAt", "DESC"]],
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  logger.info(`Retrieved ${availabilities.length} availabilities for client: ${clientId}`);

  return availabilities;
};