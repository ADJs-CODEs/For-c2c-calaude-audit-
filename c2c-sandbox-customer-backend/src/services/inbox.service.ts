import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { Message } from "../models/v1/message.model";
import { User } from "../models/v1/user.model";
import { QueryTypes } from "sequelize";
import { sendStandardSlackNotification } from "../utils/slack-helpers";
import { SlackChannel } from "../utils/enum";
import { SlackNode, SlackProvider, SlackSeverity, SlackEventType } from "../utils/enum";

const logger = getServiceLogger("inbox-service");

export interface CreateMessagePayload {
  title: string;
  body: string;
  class?: "security" | "alert";
  action?: {
    title?: string;
    url?: string;
  };
}

export interface UpdateMessagePayload {
  id: string;
  read?: boolean;
  archived?: boolean;
}

export interface BulkUpdateMessagesPayload {
  request: string;
}

export interface InboxServiceResponse {
  success: boolean;
  message: string;
  data?: any;
}

/**
 * Inbox Service - Handles message operations for user inbox
 */
export class InboxService {
  /**
   * Get all messages for a user
   */
  static async getUserMessages(
    userId: string,
    messageClass?: string
  ): Promise<Message[]> {
    logger.info(`[GetUserMessages] User ${userId} retrieving messages`);

    try {
      const whereClause: any = { userId };

      if (messageClass && messageClass !== "all") {
        whereClause.class = messageClass;
      }

      const messages = await Message.findAll({
        where: whereClause,
        order: [["createdAt", "DESC"]],
      });

      logger.info(`[GetUserMessages] User ${userId} retrieved ${messages.length} messages`);
      return messages;
    } catch (error) {
      logger.error(`[GetUserMessages] Failed to retrieve messages for user ${userId}: ${error}`);
      throw new ErrorHandler("Failed to retrieve messages", 500);
    }
  }

  /**
   * Create a new message for a user
   */
  static async createMessage(
    userId: string,
    payload: CreateMessagePayload
  ): Promise<Message> {
    logger.info(`[CreateMessage] User ${userId} creating new message`);

    try {
      const message = await Message.create({
        userId,
        title: payload.title,
        body: payload.body,
        class: payload.class || "alert",
        action: payload.action || null,
      });

      // Get user details for Slack notification
      const user = await User.findByPk(userId);

      // Send Slack notification
      setImmediate(async () => {
        try {
          await sendStandardSlackNotification({
            node: SlackNode.USER_MANAGEMENT,
            provider: SlackProvider.SYSTEM,
            severity: SlackSeverity.INFO,
            trigger: `Message created: ${user?.email || userId}`,
            type: SlackEventType.SYSTEM_NOTIFICATION,
            body: `A new message was created for user.
User: ${user?.firstName || 'Unknown'} ${user?.lastName || 'Unknown'} (${user?.email || userId})
Message ID: ${message.id}
Message Title: ${message.title}
Message Class: ${message.class}`,
            teamMentions: "CSM",
            channel: SlackChannel.TOWN_CRIER,
          });
          logger.info(`✅ Slack notification sent for message creation: ${user?.email || userId}`);
        } catch (error: any) {
          logger.error(`❌ Failed to send Slack notification: ${error.message}`);
        }
      });

      logger.info(`[CreateMessage] User ${userId} created message ${message.id}`);
      return message;
    } catch (error) {
      logger.error(`[CreateMessage] Failed to create message for user ${userId}: ${error}`);
      throw new ErrorHandler("Failed to create message", 500);
    }
  }

  /**
   * Update a specific message
   */
  static async updateMessage(
    userId: string,
    payload: UpdateMessagePayload
  ): Promise<Message> {
    logger.info(`[UpdateMessage] User ${userId} updating message ${payload.id}`);

    try {
      const message = await Message.findOne({
        where: { id: payload.id, userId },
      });

      if (!message) {
        throw new ErrorHandler("Message not found", 404);
      }

      // Get user details for Slack notification
      const user = await User.findByPk(userId);
      const previousRead = message.read;
      const previousArchived = message.archived;

      if (payload.read !== undefined) {
        message.read = payload.read;
      }

      if (payload.archived !== undefined) {
        message.archived = payload.archived;
      }

      await message.save();

      // Send Slack notification
      setImmediate(async () => {
        try {
          await sendStandardSlackNotification({
            node: SlackNode.USER_MANAGEMENT,
            provider: SlackProvider.SYSTEM,
            severity: SlackSeverity.INFO,
            trigger: `Message updated: ${user?.email || userId}`,
            type: SlackEventType.SYSTEM_NOTIFICATION,
            body: `A message was updated by user.
User: ${user?.firstName || 'Unknown'} ${user?.lastName || 'Unknown'} (${user?.email || userId})
Message ID: ${message.id}
Message Title: ${message.title}
Previous State: Read=${previousRead}, Archived=${previousArchived}
New State: Read=${message.read}, Archived=${message.archived}`,
            teamMentions: "CSM",
            channel: SlackChannel.TOWN_CRIER,
          });
          logger.info(`✅ Slack notification sent for message update: ${user?.email || userId}`);
        } catch (error: any) {
          logger.error(`❌ Failed to send Slack notification: ${error.message}`);
        }
      });

      logger.info(`[UpdateMessage] User ${userId} updated message ${payload.id}`);
      return message;
    } catch (error) {
      if (error instanceof ErrorHandler) {
        throw error;
      }
      logger.error(`[UpdateMessage] Failed to update message for user ${userId}: ${error}`);
      throw new ErrorHandler("Failed to update message", 500);
    }
  }

  /**
   * Delete a specific message
   */
  static async deleteMessage(
    userId: string,
    messageId: string
  ): Promise<Message> {
    logger.info(`[DeleteMessage] User ${userId} deleting message ${messageId}`);

    try {
      const message = await Message.findOne({
        where: { id: messageId, userId },
      });

      if (!message) {
        throw new ErrorHandler("Message not found", 404);
      }

      // Get user details for Slack notification
      const user = await User.findByPk(userId);

      await message.destroy();

      // Send Slack notification
      setImmediate(async () => {
        try {
          await sendStandardSlackNotification({
            node: SlackNode.USER_MANAGEMENT,
            provider: SlackProvider.SYSTEM,
            severity: SlackSeverity.INFO,
            trigger: `Message deleted: ${user?.email || userId}`,
            type: SlackEventType.SYSTEM_NOTIFICATION,
            body: `A message was deleted by user.
User: ${user?.firstName || 'Unknown'} ${user?.lastName || 'Unknown'} (${user?.email || userId})
Message ID: ${messageId}
Message Title: ${message.title}`,
            teamMentions: "CSM",
            channel: SlackChannel.TOWN_CRIER,
          });
          logger.info(`✅ Slack notification sent for message deletion: ${user?.email || userId}`);
        } catch (error: any) {
          logger.error(`❌ Failed to send Slack notification: ${error.message}`);
        }
      });

      logger.info(`[DeleteMessage] User ${userId} deleted message ${messageId}`);
      return message;
    } catch (error) {
      if (error instanceof ErrorHandler) {
        throw error;
      }
      logger.error(`[DeleteMessage] Failed to delete message for user ${userId}: ${error}`);
      throw new ErrorHandler("Failed to delete message", 500);
    }
  }

  /**
   * Bulk update messages based on request type
   */
  static async bulkUpdateMessages(
    userId: string,
    payload: BulkUpdateMessagesPayload
  ): Promise<void> {
    logger.info(`[BulkUpdateMessages] User ${userId} performing bulk update: ${payload.request}`);

    try {
      switch (payload.request) {
        case "archive":
          await Message.update(
            { archived: true },
            { where: { userId, archived: false } }
          );
          break;

        case "unarchive":
          await Message.update(
            { archived: false },
            { where: { userId, archived: true } }
          );
          break;

        case "markRead":
          await Message.update(
            { read: true },
            { where: { userId, read: false } }
          );
          break;

        case "markUnread":
          await Message.update(
            { read: false },
            { where: { userId, read: true } }
          );
          break;

        case "markAllRead":
          await Message.update(
            { read: true },
            { where: { userId } }
          );
          break;

        case "archiveAll":
          await Message.update(
            { archived: true },
            { where: { userId, archived: false } }
          );
          break;

        case "archiveRead":
          await Message.update(
            { archived: true },
            { where: { userId, read: true, archived: false } }
          );
          break;

        case "archiveUnread":
          await Message.update(
            { archived: true },
            { where: { userId, read: false, archived: false } }
          );
          break;

        case "deleteAll":
          await Message.destroy({
            where: { userId },
            force: true, // Hard delete
          });
          break;

        case "deleteRead":
          await Message.destroy({
            where: { userId, read: true },
            force: true, // Hard delete
          });
          break;

        case "deleteUnread":
          await Message.destroy({
            where: { userId, read: false },
            force: true, // Hard delete
          });
          break;

        case "deleteArchived":
          await Message.destroy({
            where: { userId, archived: true },
            force: true, // Hard delete
          });
          break;

        default:
          throw new ErrorHandler("Invalid bulk update request", 400);
      }

      logger.info(`[BulkUpdateMessages] User ${userId} completed bulk update: ${payload.request}`);
    } catch (error) {
      if (error instanceof ErrorHandler) {
        throw error;
      }
      logger.error(`[BulkUpdateMessages] Failed to perform bulk update for user ${userId}: ${error}`);
      throw new ErrorHandler("Failed to perform bulk update", 500);
    }
  }

  /**
   * Delete all messages for a user
   */
  static async deleteAllMessages(userId: string): Promise<void> {
    logger.info(`[DeleteAllMessages] User ${userId} deleting all messages`);

    try {
      // Get user details for Slack notification
      const user = await User.findByPk(userId);

      await Message.destroy({
        where: { userId },
        force: true, // Hard delete
      });

      // Send Slack notification
      setImmediate(async () => {
        try {
          await sendStandardSlackNotification({
            node: SlackNode.USER_MANAGEMENT,
            provider: SlackProvider.SYSTEM,
            severity: SlackSeverity.INFO,
            trigger: `All messages deleted: ${user?.email || userId}`,
            type: SlackEventType.SYSTEM_NOTIFICATION,
            body: `All messages were deleted by user.
User: ${user?.firstName || 'Unknown'} ${user?.lastName || 'Unknown'} (${user?.email || userId})
Action: Bulk delete all messages`,
            teamMentions: "CSM",
            channel: SlackChannel.TOWN_CRIER,
          });
          logger.info(`✅ Slack notification sent for bulk message deletion: ${user?.email || userId}`);
        } catch (error: any) {
          logger.error(`❌ Failed to send Slack notification: ${error.message}`);
        }
      });

      logger.info(`[DeleteAllMessages] User ${userId} deleted all messages`);
    } catch (error) {
      logger.error(`[DeleteAllMessages] Failed to delete all messages for user ${userId}: ${error}`);
      throw new ErrorHandler("Failed to delete all messages", 500);
    }
  }

  /**
   * Get message statistics for a user
   */
  static async getMessageStats(userId: string): Promise<{
    total: number;
    unread: number;
    archived: number;
    security: number;
    alert: number;
  }> {
    logger.info(`[GetMessageStats] User ${userId} retrieving message statistics`);

    try {
      // Use a single query with GROUP BY to get all stats at once
      const [results] = await Message.sequelize!.query(`
        SELECT 
          COUNT(*) as total,
          SUM(CASE WHEN read = false THEN 1 ELSE 0 END) as unread,
          SUM(CASE WHEN archived = true THEN 1 ELSE 0 END) as archived,
          SUM(CASE WHEN class = 'security' THEN 1 ELSE 0 END) as security,
          SUM(CASE WHEN class = 'alert' THEN 1 ELSE 0 END) as alert
        FROM messages 
        WHERE userId = :userId
      `, {
        replacements: { userId },
        type: QueryTypes.SELECT
      }) as any[];

      const stats = {
        total: parseInt(results[0]?.total || '0'),
        unread: parseInt(results[0]?.unread || '0'),
        archived: parseInt(results[0]?.archived || '0'),
        security: parseInt(results[0]?.security || '0'),
        alert: parseInt(results[0]?.alert || '0'),
      };

      logger.info(`[GetMessageStats] User ${userId} statistics: ${JSON.stringify(stats)}`);
      return stats;
    } catch (error) {
      logger.error(`[GetMessageStats] Failed to get message statistics for user ${userId}: ${error}`);
      throw new ErrorHandler("Failed to get message statistics", 500);
    }
  }
}