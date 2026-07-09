import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  createSchedule,
  getScheduleById,
  getMySchedules,
  getCoachSchedulesPublic,
  getPublicScheduleById,
  updateSchedule,
  deleteSchedule,
  getAllSchedules,
  bookSession,
  getMySessions,
  getCoachSessions,
  cancelSession,
  getSessionById,
} from "../../controllers/v1/schedule.controller";

const scheduleRouterV1 = Router();

// AUTH MIDDLEWARE - All routes below require authentication
scheduleRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// ============================================
// SCHEDULE ROUTES
// ============================================

// Create a new schedule (Coach only)
scheduleRouterV1.post("/", createSchedule);

// Get authenticated coach's schedules
scheduleRouterV1.get("/my-schedules", getMySchedules);

// Get all schedules (Admin only)
scheduleRouterV1.get("/all", getAllSchedules);

// ============================================
// SESSION BOOKING ROUTES
// ============================================

// Book a session with a coach
scheduleRouterV1.post("/book", bookSession);

// Get authenticated client's sessions
scheduleRouterV1.get("/sessions/my-sessions", getMySessions);

// Get authenticated coach's sessions
scheduleRouterV1.get("/sessions/coach-sessions", getCoachSessions);

// Cancel a session
scheduleRouterV1.delete("/sessions/:sessionId", cancelSession);

// Get session by ID
scheduleRouterV1.get("/sessions/:sessionId", getSessionById);

// ============================================
// PUBLIC SCHEDULE ROUTES (with timezone conversion)
// ============================================

// Get a coach's public schedules (with timezone conversion)
scheduleRouterV1.get("/coach/:coachId", getCoachSchedulesPublic);

// Get public schedule by ID (with timezone conversion)
scheduleRouterV1.get("/public/:scheduleId", getPublicScheduleById);

// ============================================
// SCHEDULE CRUD ROUTES
// ============================================

// Get schedule by ID
scheduleRouterV1.get("/:scheduleId", getScheduleById);

// Update a schedule (Coach only - own schedules)
scheduleRouterV1.patch("/:scheduleId", updateSchedule);

// Delete a schedule (Coach only - own schedules)
scheduleRouterV1.delete("/:scheduleId", deleteSchedule);

export default scheduleRouterV1;