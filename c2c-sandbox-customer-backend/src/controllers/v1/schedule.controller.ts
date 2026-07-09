import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import {
  handleCreateSchedule,
  handleGetScheduleById,
  handleGetCoachSchedules,
  handleGetPublicCoachSchedules,
  handleGetPublicScheduleById,
  handleUpdateSchedule,
  handleDeleteSchedule,
  handleGetAllSchedules,
  handleBookSession,
  handleGetClientSessions,
  handleGetCoachSessions,
  handleCancelSession,
  IBookingRequest,
  handleGetSessionById,
} from "../../services/schedule.service";
import { IScheduleCreate, IScheduleUpdate } from "../../types/schedule.types";

const logger = getServiceLogger("schedule-controller");

/**
 * Create a new schedule (Coach only)
 * POST /api/v1/schedules
 */
export const createSchedule = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const host = req.headers.host || req.headers.origin || "localhost";
    const scheduleData: IScheduleCreate = req.body;

    const schedule = await handleCreateSchedule(
      scheduleData,
      user.id,
      host,
    );

    res.apiSuccess(
      { schedule },
      "Schedule created successfully",
      201,
    );

    logger.info(`Schedule created by coach: ${user.id}`);
  },
);

/**
 * Get schedule by ID
 * GET /api/v1/schedules/:scheduleId
 */
export const getScheduleById = catchAsyncError(
  async (req: Request, res: Response) => {
    const { scheduleId } = req.params;

    const schedule = await handleGetScheduleById(scheduleId);

    res.apiSuccess(
      { schedule },
      "Schedule retrieved successfully",
      200,
    );

    logger.info(`Schedule retrieved: ${scheduleId}`);
  },
);

/**
 * Get all schedules for the authenticated coach
 * GET /api/v1/schedules/my-schedules
 */
export const getMySchedules = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;

    const schedules = await handleGetCoachSchedules(user.id);

    res.apiSuccess(
      { schedules, count: schedules.length },
      "Schedules retrieved successfully",
      200,
    );

    logger.info(`Retrieved ${schedules.length} schedules for coach: ${user.id}`);
  },
);

/**
 * Get public schedules for a coach by their ID (All authenticated users)
 * Times are converted to client's timezone
 * GET /api/v1/schedules/coach/:coachId
 */
export const getCoachSchedulesPublic = catchAsyncError(
  async (req: Request, res: Response) => {
    const { coachId } = req.params;
    const { timezone } = req.query;

    const schedules = await handleGetPublicCoachSchedules(
      coachId,
      timezone as string,
    );

    res.apiSuccess(
      { schedules, count: schedules.length },
      "Coach schedules retrieved successfully",
      200,
    );

    logger.info(`Public schedules retrieved for coach: ${coachId}`);
  },
);

/**
 * Get public schedule by ID with timezone conversion
 * GET /api/v1/schedules/public/:scheduleId
 */
export const getPublicScheduleById = catchAsyncError(
  async (req: Request, res: Response) => {
    const { scheduleId } = req.params;
    const { timezone } = req.query;

    const schedule = await handleGetPublicScheduleById(
      scheduleId,
      timezone as string,
    );

    res.apiSuccess(
      { schedule },
      "Schedule retrieved successfully",
      200,
    );

    logger.info(`Public schedule retrieved: ${scheduleId}`);
  },
);

/**
 * Update a schedule (Coach only - own schedules)
 * PATCH /api/v1/schedules/:scheduleId
 */
export const updateSchedule = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const { scheduleId } = req.params;
    const host = req.headers.host || req.headers.origin || "localhost";
    const updateData: IScheduleUpdate = req.body;

    const schedule = await handleUpdateSchedule(
      scheduleId,
      updateData,
      user.id,
      host,
    );

    res.apiSuccess(
      { schedule },
      "Schedule updated successfully",
      200,
    );

    logger.info(`Schedule updated: ${scheduleId} by coach: ${user.id}`);
  },
);

/**
 * Delete a schedule (Coach only - own schedules)
 * DELETE /api/v1/schedules/:scheduleId
 */
export const deleteSchedule = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const { scheduleId } = req.params;
    const host = req.headers.host || req.headers.origin || "localhost";

    await handleDeleteSchedule(scheduleId, user.id, host);

    res.apiSuccess(
      null,
      "Schedule deleted successfully",
      200,
    );

    logger.info(`Schedule deleted: ${scheduleId} by coach: ${user.id}`);
  },
);

/**
 * Get all schedules (Admin only)
 * GET /api/v1/schedules/all
 */
export const getAllSchedules = catchAsyncError(
  async (req: Request, res: Response) => {
    const schedules = await handleGetAllSchedules();

    res.apiSuccess(
      { schedules, count: schedules.length },
      "All schedules retrieved successfully",
      200,
    );

    logger.info(`Retrieved all ${schedules.length} schedules`);
  },
);

// ============================================
// SESSION BOOKING CONTROLLERS
// ============================================

/**
 * Book a session with a coach
 * POST /api/v1/schedules/book
 */
export const bookSession = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const host = req.headers.host || req.headers.origin || "localhost";
    const bookingData: IBookingRequest = req.body;

    const session = await handleBookSession(
      user.id,
      bookingData,
      host,
    );

    res.apiSuccess(
      { session },
      "Session booked successfully",
      201,
    );

    logger.info(`Session booked by client: ${user.id} with coach: ${bookingData.coachId}`);
  },
);

/**
 * Get Screening Preparation and Interview Panel sessions for the authenticated client
 * GET /api/v1/schedules/sessions/my-sessions
 */
export const getMySessions = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;

    const sessions = await handleGetClientSessions(user.id);

  // Filter for Screening Preparation and Interview Panel sessions
  const filteredSessions = sessions.filter(session =>
    session.sessionType === 'screening_preparation' ||
    session.sessionType === 'interview_panel'
  );

  // Count each type
  const screeningCount = filteredSessions.filter(s => s.sessionType === 'screening_preparation').length;
  const interviewCount = filteredSessions.filter(s => s.sessionType === 'interview_panel').length;

  res.apiSuccess(
    { sessions, screeningCount, interviewCount },
    "Sessions retrieved successfully",
    200,
  );

    logger.info(`Retrieved ${filteredSessions.length} sessions for client: ${user.id}`);
  },
);

/**
 * Get sessions for the authenticated coach
 * GET /api/v1/schedules/sessions/coach-sessions
 */
export const getCoachSessions = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;

    const sessions = await handleGetCoachSessions(user.id);

    res.apiSuccess(
      { sessions, count: sessions.length },
      "Coach sessions retrieved successfully",
      200,
    );

    logger.info(`Retrieved ${sessions.length} sessions for coach: ${user.id}`);
  },
);

/**
 * Cancel a session
 * DELETE /api/v1/schedules/sessions/:sessionId
 */
export const cancelSession = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const { sessionId } = req.params;
    const host = req.headers.host || req.headers.origin || "localhost";

    const session = await handleCancelSession(sessionId, user.id, host);

    res.apiSuccess(
      { session },
      "Session cancelled successfully",
      200,
    );

    logger.info(`Session cancelled: ${sessionId} by user: ${user.id}`);
  },
);

/**
 * Get session by ID
 * GET /api/v1/schedules/sessions/:sessionId
 */
export const getSessionById = catchAsyncError(
  async (req: Request, res: Response) => {
    const { sessionId } = req.params;

    const session = await handleGetSessionById(sessionId);

    res.apiSuccess(
      { session },
      "Session retrieved successfully",
      200,
    );

    logger.info(`Session retrieved: ${sessionId}`);
  },
);
