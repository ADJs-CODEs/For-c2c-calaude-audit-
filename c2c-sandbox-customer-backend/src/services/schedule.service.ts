import { Schedule } from "../models/v1/schedule.model";
import { Session } from "../models/v1/session.model";
import { User } from "../models/v1/user.model";
import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { DayOfWeek, Role, SessionStatus, SessionType, SlackChannel, SlackEventType, SlackNode, SlackProvider, SlackSeverity } from "../utils/enum";
import { IScheduleCreate, IScheduleUpdate, TimeSlot } from "../types/schedule.types";
import { SlackService } from "./slack.service";
import { getEnvironmentFromHost } from "../utils/slack-helpers";
import {
  sendBookSessionClientEmail,
  sendBookSessionCoachEmail,
  sendBookSessionTeamEmail,
} from "./email.service";
import {
  convertScheduleForClient,
  convertTimeSlotsToTimezone,
  normalizeTimezone,
  ScheduleWithConvertedTime,
} from "../utils/timezone";

const logger = getServiceLogger("schedule-service");

/**
 * Validate that a user is a coach
 */
export const validateCoach = async (coachId: string): Promise<User> => {
  if (!coachId) {
    throw new ErrorHandler("Invalid coach ID format", 400);
  }

  const coach = await User.findByPk(coachId);

  if (!coach) {
    throw new ErrorHandler("Coach not found", 404);
  }

  if (coach.role !== Role.COACH) {
    throw new ErrorHandler("Only users with coach role can have schedules", 403);
  }

  return coach;
};

/**
 * Validate time slots
 */
export const validateTimeSlots = (timeSlots: TimeSlot[]): void => {
  if (!Array.isArray(timeSlots)) {
    throw new ErrorHandler("Time slots must be an array", 400);
  }

  const timeRegex = /^([0-1]?[0-9]|2[0-3]):([0-5][0-9])$/;

  for (const slot of timeSlots) {
    if (!slot.startTime || !slot.endTime) {
      throw new ErrorHandler("Each time slot must have startTime and endTime", 400);
    }

    if (!timeRegex.test(slot.startTime) || !timeRegex.test(slot.endTime)) {
      throw new ErrorHandler(
        "Time format must be HH:MM (e.g., '09:00', '14:30')",
        400,
      );
    }

    // Validate that endTime is after startTime
    const [startHour, startMin] = slot.startTime.split(":").map(Number);
    const [endHour, endMin] = slot.endTime.split(":").map(Number);
    const startMinutes = startHour * 60 + startMin;
    const endMinutes = endHour * 60 + endMin;

    if (endMinutes <= startMinutes) {
      throw new ErrorHandler(
        `End time (${slot.endTime}) must be after start time (${slot.startTime})`,
        400,
      );
    }
  }
};

/**
 * Create a new schedule
 */
export const handleCreateSchedule = async (
  scheduleData: IScheduleCreate,
  coachId: string,
  host: string,
): Promise<Schedule> => {
  // Validate coach
  const coach = await validateCoach(coachId);

  // Validate day if provided
  if (scheduleData.day) {
    const validDays = Object.values(DayOfWeek);
    if (!validDays.includes(scheduleData.day as DayOfWeek)) {
      throw new ErrorHandler(
        `Invalid day. Valid days are: ${validDays.join(", ")}`,
        400,
      );
    }
  }

  // Validate time slots if provided
  if (scheduleData.time && scheduleData.time.length > 0) {
    validateTimeSlots(scheduleData.time);
  }

  // Create schedule
  const schedule = await Schedule.create({
    timezone: scheduleData.timezone,
    date: scheduleData.date,
    day: scheduleData.day,
    time: scheduleData.time || [],
    isAvailable: scheduleData.isAvailable ?? true,
    coachId: coachId,
  });

  logger.info(`Schedule created: ${schedule.id} for coach: ${coachId}`);

  // Send Slack notification
  const location = getEnvironmentFromHost(host);
  const timeSlotsInfo = schedule.time && schedule.time.length > 0
    ? schedule.time.map((t) => `${t.startTime}-${t.endTime}`).join(", ")
    : "No time slots";

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Schedule created: ${coach.email}`,
        type: SlackEventType.PROFILE_UPDATE,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: "CSM",
        body: `Coach schedule created successfully.
Coach: ${coach.firstName} ${coach.lastName} (${coach.email})
Schedule ID: ${schedule.id}
Day: ${schedule.day || "Not specified"}
Date: ${schedule.date || "Not specified"}
Time Slots: ${timeSlotsInfo}
Timezone: ${schedule.timezone || "Not specified"}
Available: ${schedule.isAvailable ? "Yes" : "No"}`,
      });
      logger.info(`✅ Slack notification sent for schedule creation: ${coach.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });

  return schedule;
};

/**
 * Get schedule by ID
 */
export const handleGetScheduleById = async (
  scheduleId: string,
): Promise<Schedule> => {
  if (!scheduleId) {
    throw new ErrorHandler("Invalid schedule ID format", 400);
  }

  const schedule = await Schedule.findByPk(scheduleId, {
    include: [
      {
        model: User,
        as: "coach",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  if (!schedule) {
    throw new ErrorHandler("Schedule not found", 404);
  }

  return schedule;
};

/**
 * Get all schedules for a coach
 */
export const handleGetCoachSchedules = async (
  coachId: string,
): Promise<Schedule[]> => {
  await validateCoach(coachId);

  const schedules = await Schedule.findAll({
    where: { coachId },
    order: [["createdAt", "DESC"]],
    include: [
      {
        model: User,
        as: "coach",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  logger.info(`Retrieved ${schedules.length} schedules for coach: ${coachId}`);

  return schedules;
};

/**
 * Get public schedules for a coach (for all users to view)
 * Returns schedules with times converted to client's timezone
 */
export const handleGetPublicCoachSchedules = async (
  coachId: string,
  clientTimezone?: string,
): Promise<ScheduleWithConvertedTime[]> => {
  // Validate coach exists
  const coach = await User.findByPk(coachId, {
    attributes: ["id", "firstName", "lastName", "email", "profilePicture", "role"],
  });

  if (!coach) {
    throw new ErrorHandler("Coach not found", 404);
  }

  if (coach.role !== Role.COACH) {
    throw new ErrorHandler("User is not a coach", 400);
  }

  // Get only available schedules that are not deleted
  const schedules = await Schedule.findAll({
    where: {
      coachId,
      isAvailable: true,
    },
    order: [["createdAt", "DESC"]],
    include: [
      {
        model: User,
        as: "coach",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  logger.info(`Retrieved ${schedules.length} public schedules for coach: ${coachId}`);

  // Convert schedules to client timezone
  const clientTz = clientTimezone || "UTC";
  const convertedSchedules = schedules.map(schedule => 
    convertScheduleForClient(schedule, clientTz)
  );

  return convertedSchedules;
};

/**
 * Get public schedule by ID with timezone conversion
 */
export const handleGetPublicScheduleById = async (
  scheduleId: string,
  clientTimezone?: string,
): Promise<ScheduleWithConvertedTime> => {
  if (!scheduleId) {
    throw new ErrorHandler("Invalid schedule ID format", 400);
  }

  const schedule = await Schedule.findByPk(scheduleId, {
    include: [
      {
        model: User,
        as: "coach",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  if (!schedule) {
    throw new ErrorHandler("Schedule not found", 404);
  }

  if (!schedule.isAvailable) {
    throw new ErrorHandler("Schedule is not available", 400);
  }

  // Convert to client timezone
  const clientTz = clientTimezone || "UTC";
  return convertScheduleForClient(schedule, clientTz);
};

/**
 * Update a schedule
 */
export const handleUpdateSchedule = async (
  scheduleId: string,
  updateData: IScheduleUpdate,
  coachId: string,
  host: string,
): Promise<Schedule> => {
  // Validate coach
  const coach = await validateCoach(coachId);

  // Find schedule
  const schedule = await Schedule.findByPk(scheduleId);

  if (!schedule) {
    throw new ErrorHandler("Schedule not found", 404);
  }

  // Verify ownership
  if (schedule.coachId !== coachId) {
    throw new ErrorHandler("You can only update your own schedules", 403);
  }

  // Validate day if provided
  if (updateData.day) {
    const validDays = Object.values(DayOfWeek);
    if (!validDays.includes(updateData.day as DayOfWeek)) {
      throw new ErrorHandler(
        `Invalid day. Valid days are: ${validDays.join(", ")}`,
        400,
      );
    }
  }

  // Validate time slots if provided
  if (updateData.time && updateData.time.length > 0) {
    validateTimeSlots(updateData.time);
  }

  // Track updated fields
  const updatedFields = Object.keys(updateData);

  // Update schedule
  await schedule.update({
    ...updateData,
    updatedAt: new Date(),
  });

  logger.info(`Schedule updated: ${scheduleId} by coach: ${coachId}`);

  // Send Slack notification
  const location = getEnvironmentFromHost(host);
  const timeSlotsInfo = schedule.time && schedule.time.length > 0
    ? schedule.time.map((t) => `${t.startTime}-${t.endTime}`).join(", ")
    : "No time slots";

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Schedule updated: ${coach.email}`,
        type: SlackEventType.PROFILE_UPDATE,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: "CSM",
        body: `Coach schedule updated successfully.
Coach: ${coach.firstName} ${coach.lastName} (${coach.email})
Schedule ID: ${schedule.id}
Updated Fields: ${updatedFields.join(", ")}
Day: ${schedule.day || "Not specified"}
Date: ${schedule.date || "Not specified"}
Time Slots: ${timeSlotsInfo}
Timezone: ${schedule.timezone || "Not specified"}
Available: ${schedule.isAvailable ? "Yes" : "No"}`,
      });
      logger.info(`✅ Slack notification sent for schedule update: ${coach.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });

  return schedule;
};

/**
 * Delete a schedule (soft delete)
 */
export const handleDeleteSchedule = async (
  scheduleId: string,
  coachId: string,
  host: string,
): Promise<void> => {
  // Validate coach
  const coach = await validateCoach(coachId);

  // Find schedule
  const schedule = await Schedule.findByPk(scheduleId);

  if (!schedule) {
    throw new ErrorHandler("Schedule not found", 404);
  }

  // Verify ownership
  if (schedule.coachId !== coachId) {
    throw new ErrorHandler("You can only delete your own schedules", 403);
  }

  // Store schedule info before deletion for Slack notification
  const scheduleInfo = {
    id: schedule.id,
    day: schedule.day,
    date: schedule.date,
    time: schedule.time,
  };

  // Soft delete
  await schedule.destroy();

  logger.info(`Schedule deleted: ${scheduleId} by coach: ${coachId}`);

  // Send Slack notification
  const location = getEnvironmentFromHost(host);
  const timeSlotsInfo = scheduleInfo.time && scheduleInfo.time.length > 0
    ? scheduleInfo.time.map((t) => `${t.startTime}-${t.endTime}`).join(", ")
    : "No time slots";

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Schedule deleted: ${coach.email}`,
        type: SlackEventType.PROFILE_UPDATE,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: "CSM",
        body: `Coach schedule deleted successfully.
Coach: ${coach.firstName} ${coach.lastName} (${coach.email})
Schedule ID: ${scheduleInfo.id}
Day: ${scheduleInfo.day || "Not specified"}
Date: ${scheduleInfo.date || "Not specified"}
Time Slots: ${timeSlotsInfo}`,
      });
      logger.info(`✅ Slack notification sent for schedule deletion: ${coach.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });
};

/**
 * Get all schedules (admin function)
 */
export const handleGetAllSchedules = async (): Promise<Schedule[]> => {
  const schedules = await Schedule.findAll({
    order: [["createdAt", "DESC"]],
    include: [
      {
        model: User,
        as: "coach",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  logger.info(`Retrieved ${schedules.length} total schedules`);

  return schedules;
};

/**
 * Booking request interface
 */
export interface IBookingRequest {
  sessionType: SessionType;
  coachId: string;
  scheduleId: string;
  timeSlotIndex?: number; // Index of the time slot in the schedule
  description?: string;
  timezone?: string;
}

/**
 * Book a session with a coach
 * Creates a new session and marks the schedule time slot as booked
 */
export const handleBookSession = async (
  clientId: string,
  bookingData: IBookingRequest,
  host: string,
): Promise<Session> => {
  // Validate client
  const client = await User.findByPk(clientId);
  if (!client) {
    throw new ErrorHandler("Client not found", 404);
  }

  // Validate coach
  const coach = await validateCoach(bookingData.coachId);

  // Validate schedule
  if (!bookingData.scheduleId) {
    throw new ErrorHandler("Invalid schedule ID format", 400);
  }

  const schedule = await Schedule.findByPk(bookingData.scheduleId);
  if (!schedule) {
    throw new ErrorHandler("Schedule not found", 404);
  }

  // Verify schedule belongs to the coach
  if (schedule.coachId !== bookingData.coachId) {
    throw new ErrorHandler("Schedule does not belong to the specified coach", 400);
  }

  // Check if schedule is available
  if (!schedule.isAvailable) {
    throw new ErrorHandler("Schedule is not available for booking", 400);
  }

  // Validate session type
  const validSessionTypes = Object.values(SessionType);
  if (!validSessionTypes.includes(bookingData.sessionType)) {
    throw new ErrorHandler(
      `Invalid session type. Valid types are: ${validSessionTypes.join(", ")}`,
      400,
    );
  }

  // Handle time slot booking
  let bookedTimeSlot: TimeSlot | null = null;
  if (bookingData.timeSlotIndex !== undefined && schedule.time && schedule.time.length > 0) {
    const slotIndex = bookingData.timeSlotIndex;
    
    if (slotIndex < 0 || slotIndex >= schedule.time.length) {
      throw new ErrorHandler("Invalid time slot index", 400);
    }

    const timeSlot = schedule.time[slotIndex];
    
    if (timeSlot.isBooked) {
      throw new ErrorHandler("Time slot is already booked", 400);
    }

    if (timeSlot.hasExpired) {
      throw new ErrorHandler("Time slot has expired", 400);
    }

    // Mark the time slot as booked
    const updatedTimeSlots = [...schedule.time];
    updatedTimeSlots[slotIndex] = {
      ...timeSlot,
      isBooked: true,
    };

    await schedule.update({ time: updatedTimeSlots });
    bookedTimeSlot = updatedTimeSlots[slotIndex];
  }

  // Generate meeting link (using default for now, can be enhanced later)
  const meetingLink = "https://meet.google.com/ipd-yhtc-kkg";

  // Create session
  const session = await Session.create({
    sessionType: bookingData.sessionType,
    sessionStatus: SessionStatus.SCHEDULED,
    time: bookedTimeSlot ? {
      startTime: bookedTimeSlot.startTime,
      endTime: bookedTimeSlot.endTime,
    } : undefined,
    duration: 60, // Default duration in minutes
    description: bookingData.description,
    meetingLink,
    scheduleId: bookingData.scheduleId,
    clientId,
    coachId: bookingData.coachId,
    timezone: bookingData.timezone || schedule.timezone,
  });

  logger.info(`Session booked: ${session.id} by client: ${clientId} with coach: ${bookingData.coachId}`);

  // Send Slack notification
  const location = getEnvironmentFromHost(host);
  const timeInfo = bookedTimeSlot 
    ? `${bookedTimeSlot.startTime} - ${bookedTimeSlot.endTime}`
    : "Time to be confirmed";

  const emailPayload = {
    sessionType: bookingData.sessionType,
    sessionId: session.id,
    startTime: bookedTimeSlot ? bookedTimeSlot.startTime : "Time to be confirmed",
    endTime: bookedTimeSlot ? bookedTimeSlot.endTime : "",
    timezone: session.timezone || "Not specified",
    meetingLink,
  };

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Session booked: ${client.email}`,
        type: SlackEventType.PROFILE_UPDATE,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: "CSM",
        body: `New session booked successfully.
Client: ${client.firstName} ${client.lastName} (${client.email})
Coach: ${coach.firstName} ${coach.lastName} (${coach.email})
Session ID: ${session.id}
Session Type: ${bookingData.sessionType}
Schedule ID: ${bookingData.scheduleId}
Time: ${timeInfo}
Timezone: ${session.timezone || "Not specified"}`,
      });
      logger.info(`✅ Slack notification sent for session booking: ${client.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }

    try {
      await sendBookSessionClientEmail({
        email: client.email,
        clientName: `${client.firstName} ${client.lastName}`,
        coachName: `${coach.firstName} ${coach.lastName}`,
        ...emailPayload,
      });
      logger.info(`✅ Booking confirmation email sent to client: ${client.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send client booking email: ${error.message}`);
    }

    try {
      await sendBookSessionCoachEmail({
        email: coach.email,
        coachName: `${coach.firstName} ${coach.lastName}`,
        clientName: `${client.firstName} ${client.lastName}`,
        clientEmail: client.email,
        ...emailPayload,
      });
      logger.info(`✅ Booking notification email sent to coach: ${coach.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send coach booking email: ${error.message}`);
    }

    try {
      await sendBookSessionTeamEmail({
        clientName: `${client.firstName} ${client.lastName}`,
        clientEmail: client.email,
        coachName: `${coach.firstName} ${coach.lastName}`,
        coachEmail: coach.email,
        ...emailPayload,
      });
      logger.info(`✅ Booking notification email sent to team`);
    } catch (error: any) {
      logger.error(`❌ Failed to send team booking email: ${error.message}`);
    }
  });

  // Return session with associations
  const createdSession = await Session.findByPk(session.id, {
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
      {
        model: User,
        as: "coach",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  return createdSession!;
};

/**
 * Get sessions for a client
 */
export const handleGetClientSessions = async (clientId: string): Promise<any[]> => {
  const sessions = await Session.findAll({
    where: { clientId },
    order: [["createdAt", "DESC"]],
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
      {
        model: User,
        as: "coach",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  const result = await Promise.all(
    sessions.map(async (session) => {
      const schedule = await Schedule.findByPk(session.scheduleId, {
        attributes: ["id", "date"],
      });

      return {
        ...session.toJSON(),
        schedule,
      };
    })
  );

  logger.info(`Retrieved ${sessions.length} sessions for client: ${clientId}`);

  return result;
};

/**
 * Get sessions for a coach
 */
export const handleGetCoachSessions = async (coachId: string): Promise<Session[]> => {
  await validateCoach(coachId);

  const sessions = await Session.findAll({
    where: { coachId },
    order: [["createdAt", "DESC"]],
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
      {
        model: User,
        as: "coach",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  logger.info(`Retrieved ${sessions.length} sessions for coach: ${coachId}`);

  return sessions;
};

/**
 * Cancel a session
 */
export const handleCancelSession = async (
  sessionId: string,
  userId: string,
  host: string,
): Promise<Session> => {
  const session = await Session.findByPk(sessionId, {
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "firstName", "lastName", "email"],
      },
      {
        model: User,
        as: "coach",
        attributes: ["id", "firstName", "lastName", "email"],
      },
    ],
  });

  if (!session) {
    throw new ErrorHandler("Session not found", 404);
  }

  // Verify user is either the client or the coach
  if (session.clientId !== userId && session.coachId !== userId) {
    throw new ErrorHandler("You can only cancel your own sessions", 403);
  }

  // Check if session can be cancelled
  if (session.sessionStatus === SessionStatus.COMPLETED) {
    throw new ErrorHandler("Cannot cancel a completed session", 400);
  }

  if (session.sessionStatus === SessionStatus.CANCELED) {
    throw new ErrorHandler("Session is already cancelled", 400);
  }

  // Update session status
  await session.update({ sessionStatus: SessionStatus.CANCELED });

  // If there was a booked time slot, release it
  if (session.scheduleId) {
    const schedule = await Schedule.findByPk(session.scheduleId);
    if (schedule && schedule.time) {
      const updatedTimeSlots = schedule.time.map((slot) => {
        if (
          session.time &&
          slot.startTime === session.time.startTime &&
          slot.endTime === session.time.endTime &&
          slot.isBooked
        ) {
          return { ...slot, isBooked: false };
        }
        return slot;
      });
      await schedule.update({ time: updatedTimeSlots });
    }
  }

  logger.info(`Session cancelled: ${sessionId} by user: ${userId}`);

  // Send Slack notification
  const location = getEnvironmentFromHost(host);
  const user = await User.findByPk(userId);

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Session cancelled: ${user?.email}`,
        type: SlackEventType.PROFILE_UPDATE,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: "CSM",
        body: `Session cancelled successfully.
Session ID: ${sessionId}
Cancelled by: ${user?.firstName} ${user?.lastName} (${user?.email})
Client: ${session.client?.firstName} ${session.client?.lastName} (${session.client?.email})
Coach: ${session.coach?.firstName} ${session.coach?.lastName} (${session.coach?.email})`,
      });
      logger.info(`✅ Slack notification sent for session cancellation: ${user?.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });

  return session;
};

/**
 * Get session by ID
 */
export const handleGetSessionById = async (sessionId: string): Promise<Session> => {
  if (!sessionId) {
    throw new ErrorHandler("Invalid session ID format", 400);
  }

  const session = await Session.findByPk(sessionId, {
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
      {
        model: User,
        as: "coach",
        attributes: ["id", "firstName", "lastName", "email", "profilePicture"],
      },
    ],
  });

  if (!session) {
    throw new ErrorHandler("Session not found", 404);
  }

  // Fetch schedule properly
  const schedule = await Schedule.findByPk(session.scheduleId, {
    attributes: ["id", "date"], // adjust fields as needed
  });

  // Attach manually (optional)
  const result = {
    ...session.toJSON(),
    schedule,
  };

  return result as unknown as Session;
};
