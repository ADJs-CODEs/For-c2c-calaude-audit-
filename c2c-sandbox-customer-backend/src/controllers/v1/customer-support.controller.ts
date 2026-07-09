import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import ErrorHandler from "../../utils/errorHandler";
import { CustomerSupportService } from "../../services/customer/support.service";
import { getServiceLogger } from "../../utils/createLogger";

const logger = getServiceLogger("customer-support-controller");

/**
 * Create new support session
 */
export const createCustomerSupportSession = catchAsyncError(async (req: any, res: Response) => {
  try {
    const session = await CustomerSupportService.createSession(req.body, req, req.user);
    return res.apiSuccess(session, "Support session created successfully", 201);
  } catch (error: any) {
    logger.error(`❌ Failed to create support session: ${error.message}`);
    return res.apiError(new ErrorHandler(error.message || "Failed to create support session", 500));
  }
});

/**
 * Send message in support session
 */
export const sendCustomerSupportMessage = catchAsyncError(async (req: any, res: Response) => {
  try {
    const { sessionId } = req.params;
    const message = await CustomerSupportService.sendMessage(sessionId, req.body, req, req.user);
    return res.apiSuccess(message, "Message sent successfully", 201);
  } catch (error: any) {
    logger.error(`❌ Failed to send message: ${error.message}`);

    if (error.message === "Support session not found or not owned by customer") {
      return res.apiError(new ErrorHandler(error.message, 404));
    }

    return res.apiError(new ErrorHandler(error.message || "Failed to send message", 500));
  }
});

/**
 * Get all messages for a session
 */
export const getCustomerSessionMessages = catchAsyncError(async (req: any, res: Response) => {
  try {
    const { sessionId } = req.params;
    const messages = await CustomerSupportService.getSessionMessages(sessionId, req.user.id);
    return res.apiSuccess(messages, "Messages retrieved successfully", 200);
  } catch (error: any) {
    logger.error(`❌ Failed to get messages: ${error.message}`);

    if (error.message === "Support session not found") {
      return res.apiError(new ErrorHandler(error.message, 404));
    }

    return res.apiError(new ErrorHandler(error.message || "Failed to retrieve messages", 500));
  }
});

/**
 * Submit customer feedback
 */
export const submitCustomerFeedback = catchAsyncError(async (req: any, res: Response) => {
  try {
    const { sessionId } = req.params;
    const { feedback, comment } = req.body;

    if (!feedback) {
      return res.apiError(new ErrorHandler("Feedback is required", 400));
    }

    const session = await CustomerSupportService.submitFeedback(sessionId, feedback, comment, req, req.user);
    return res.apiSuccess(session, "Feedback submitted successfully", 200);
  } catch (error: any) {
    logger.error(`❌ Failed to submit feedback: ${error.message}`);

    if (error.message === "Support session not found or not owned by customer") {
      return res.apiError(new ErrorHandler(error.message, 404));
    }

    return res.apiError(new ErrorHandler(error.message || "Failed to submit feedback", 500));
  }
});

/**
 * End support session
 */
export const endCustomerSupportSession = catchAsyncError(async (req: any, res: Response) => {
  try {
    const { sessionId } = req.params;
    const session = await CustomerSupportService.endSession(sessionId, req, req.user);
    return res.apiSuccess(session, "Support session closed successfully", 200);
  } catch (error: any) {
    logger.error(`❌ Failed to close session: ${error.message}`);

    if (error.message === "Support session not found or cannot be closed") {
      return res.apiError(new ErrorHandler(error.message, 404));
    }

    return res.apiError(new ErrorHandler(error.message || "Failed to close session", 500));
  }
});

/**
 * Get all customer support sessions
 */
export const getCustomerSessions = catchAsyncError(async (req: any, res: Response) => {
  try {
    const sessions = await CustomerSupportService.getCustomerSessions(req.user.id);
    return res.apiSuccess(sessions, "Support sessions retrieved successfully", 200);
  } catch (error: any) {
    logger.error(`❌ Failed to get sessions: ${error.message}`);
    return res.apiError(new ErrorHandler(error.message || "Failed to retrieve sessions", 500));
  }
});