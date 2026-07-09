import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import ApiResponse from "../../utils/apiResponse";
import { InboxService } from "../../services/inbox.service";

const logger = getServiceLogger("inbox-controller");

/**
 * Get all messages for the authenticated user
 * @route GET /api/v1/inbox
 */
export const getUserMessages = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { class: messageClass } = req.query;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const messages = await InboxService.getUserMessages(
      userId,
      messageClass as string
    );

    res.status(200).json(ApiResponse.success({
      message: "Messages retrieved successfully",
      data: { messages },
    }));
    logger.info(`[GetUserMessages] User ${userId} retrieved ${messages.length} messages`);
  }
);

/**
 * Create a new message for the authenticated user
 * @route POST /api/v1/inbox
 */
export const createMessage = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { title, body, class: messageClass, action } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!title || !body) {
      throw new ErrorHandler("Title and body are required", 400);
    }

    const message = await InboxService.createMessage(userId, {
      title,
      body,
      class: messageClass,
      action,
    });

    res.status(201).json(ApiResponse.success({
      message: "Message created successfully",
      data: { message },
    }));
    logger.info(`[CreateMessage] User ${userId} created message ${message.id}`);
  }
);

/**
 * Update a specific message for the authenticated user
 * @route PUT /api/v1/inbox/:id
 */
export const updateMessage = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;
    const { read, archived } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Message ID is required", 400);
    }

    const message = await InboxService.updateMessage(userId, {
      id,
      read,
      archived,
    });

    res.status(200).json(ApiResponse.success({
      message: "Message updated successfully",
      data: { message },
    }));
    logger.info(`[UpdateMessage] User ${userId} updated message ${id}`);
  }
);

/**
 * Delete a specific message for the authenticated user
 * @route DELETE /api/v1/inbox/:id
 */
export const deleteMessage = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Message ID is required", 400);
    }

    await InboxService.deleteMessage(userId, id);

    res.status(200).json(ApiResponse.success({
      message: "Message deleted successfully",
    }));
    logger.info(`[DeleteMessage] User ${userId} deleted message ${id}`);
  }
);

/**
 * Bulk update messages for the authenticated user
 * @route PATCH /api/v1/inbox
 */
export const bulkUpdateMessages = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { request } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!request) {
      throw new ErrorHandler("Request type is required", 400);
    }

    await InboxService.bulkUpdateMessages(userId, { request });

    res.status(200).json(ApiResponse.success({
      message: "Bulk update completed successfully",
    }));
    logger.info(`[BulkUpdateMessages] User ${userId} performed bulk update: ${request}`);
  }
);

/**
 * Delete all messages for the authenticated user
 * @route DELETE /api/v1/inbox
 */
export const deleteAllMessages = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    await InboxService.deleteAllMessages(userId);

    res.status(200).json(ApiResponse.success({
      message: "All messages deleted successfully",
    }));
    logger.info(`[DeleteAllMessages] User ${userId} deleted all messages`);
  }
);

/**
 * Get message statistics for the authenticated user
 * @route GET /api/v1/inbox/stats
 */
export const getMessageStats = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const stats = await InboxService.getMessageStats(userId);

    res.status(200).json(ApiResponse.success({
      message: "Message statistics retrieved successfully",
      data: { stats },
    }));
    logger.info(`[GetMessageStats] User ${userId} retrieved message statistics`);
  }
);