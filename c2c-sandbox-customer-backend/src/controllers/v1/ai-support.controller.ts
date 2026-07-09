import { Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import ApiResponse from "../../utils/apiResponse";
import { AISupportService } from "../../services/ai-support.service";

const logger = getServiceLogger("ai-support-controller");

/**
 * Create a new chat session
 * @route POST /api/v1/ai-support/session
 */
export const createSession = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const sessionId = uuidv4();

    logger.info(`[CreateSession] Creating new session: ${sessionId} for user: ${user?.id || "anonymous"}`);

    res.status(201).json(
      ApiResponse.success({
        message: "Chat session created successfully",
        data: { sessionId },
      })
    );
    logger.info(`[CreateSession] Successfully created session: ${sessionId}`);
  }
);

/**
 * Get chat messages by session ID
 * @route GET /api/v1/ai-support
 */
export const getChatMessages = catchAsyncError(
  async (req: Request, res: Response) => {
    const { sessionId } = req.query;

    if (!sessionId || typeof sessionId !== "string") {
      throw new ErrorHandler("Session ID is required", 400);
    }

    const messages = await AISupportService.getChatMessages(sessionId);

    res.status(200).json(
      ApiResponse.success({
        message: "Chat messages retrieved successfully",
        data: { messages },
      })
    );
    logger.info(`[GetChatMessages] Retrieved messages for session: ${sessionId}`);
  }
);

/**
 * Send a message and get AI response
 * @route POST /api/v1/ai-support
 */
export const sendMessage = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const { message, sessionId, jobUrl } = req.body;

    if (!sessionId || typeof message !== "string" || !message.trim()) {
      throw new ErrorHandler("Missing required fields or invalid message", 400);
    }

    const result = await AISupportService.sendMessage({
      message,
      sessionId,
      userId: user?.id,
      jobUrl,
    });

    res.status(200).json(
      ApiResponse.success({
        message: "Message processed successfully",
        data: result,
      })
    );
    logger.info(`[SendMessage] Processed message for session: ${sessionId}`);
  }
);

/**
 * Delete a chat session
 * @route DELETE /api/v1/ai-support
 */
export const deleteChat = catchAsyncError(
  async (req: Request, res: Response) => {
    const { sessionId } = req.query;

    if (!sessionId || typeof sessionId !== "string") {
      throw new ErrorHandler("Session ID is required", 400);
    }

    await AISupportService.deleteChat(sessionId);

    res.status(200).json(
      ApiResponse.success({
        message: "Chat session deleted successfully",
      })
    );
    logger.info(`[DeleteChat] Deleted chat session: ${sessionId}`);
  }
);