import { Op } from "sequelize";
import { SupportSession } from "../../models/v1/support-session.model";
import { SupportConversation } from "../../models/v1/chat-message.model";
import { getServiceLogger } from "../../utils/createLogger";
import { SlackService } from "../slack.service";
import { getEnvironmentFromHost } from "../../utils/slack-helpers";
import { SlackChannel, SlackEventType, SlackNode, SlackProvider, SlackSeverity } from "../../utils/enum";

const logger = getServiceLogger("customer-support-service");

export class CustomerSupportService {

  /**
   * Send Slack notification (non-blocking)
   */
  private static async notifySlack(host: string, action: string, message: string, user: any) {
    setImmediate(async () => {
      try {
        const location = getEnvironmentFromHost(host);

        await SlackService.notify({
          location,
          host,
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: `Support ${action}`,
          type: SlackEventType.SUPPORT_MESSAGE,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          body: message.trim(),
        });
      } catch (err) {
        logger.error(`❌ Slack notification failed: ${err}`);
      }
    });
  }

  /**
   * Create new support session for customer
   */
  static async createSession(data: { subject?: string }, req: any, user: any): Promise<SupportSession> {
    try {
      const session = await SupportSession.create({
        customerId: user.id,
        subject: data.subject,
        startedAt: new Date(),
        status: "open"
      });

      // Send Slack notification
      const host = req.headers.host || req.headers.origin || "localhost";
      const userInfo = `${user.email} (${user.firstName} ${user.lastName})`;
      
      const slackMessage = `
👋 **NEW CUSTOMER SUPPORT REQUEST** 👋
• Customer: ${userInfo}
• Subject: ${data.subject || 'General Support'}
• Session ID: ${session.id}
• Timestamp: ${new Date().toISOString()}
• *Next Step:* Support team to assign and triage
      `;
      
      setImmediate(async () => {
        try {
          await this.notifySlack(host, "Session Created", slackMessage, user);
        } catch (err) {
          logger.warn(`Could not send Slack notification: ${err}`);
        }
      });

      logger.info(`✅ Customer ${user.id} created support session: ${session.id}`);
      return session.toJSON();
    } catch (error: any) {
      logger.error(`❌ Failed to create support session: ${error.message}`);
      throw error;
    }
  }

  /**
   * Send message from customer
   */
  static async sendMessage(
    sessionId: string,
    data: { message: string; feedback?: string },
    req: any,
    user: any
  ): Promise<SupportConversation> {
    try {
      const session = await SupportSession.findOne({
        where: { id: sessionId, customerId: user.id }
      });
      
      if (!session) {
        throw new Error("Support session not found or not owned by customer");
      }

      const message = await SupportConversation.create({
        supportSessionId: sessionId,
        message: data.message,
        senderType: "customer",
        senderId: user.id,
        feedback: data.feedback as any
      });

      // Send Slack notification
      const host = req.headers.host || req.headers.origin || "localhost";
      const userInfo = `${user.email} (${user.firstName} ${user.lastName})`;
      
      const slackMessage = `
💬 **CUSTOMER SENT MESSAGE** 💬
• Session ID: ${sessionId}
• Customer: ${userInfo}
• Message: ${data.message.substring(0, 200)}${data.message.length > 200 ? '...' : ''}
${data.feedback ? `• Feedback: ${data.feedback}` : ''}
• Timestamp: ${new Date().toISOString()}
      `;
      
      setImmediate(async () => {
        try {
          await this.notifySlack(host, "Message Received", slackMessage, user);
        } catch (err) {
          logger.warn(`Could not send Slack notification: ${err}`);
        }
      });

      // Update session status to active
      if (session.status === "open") {
        await session.update({ status: "active" });
      }

      logger.info(`✅ Customer ${user.id} sent message to session: ${sessionId}`);
      return message.toJSON();
    } catch (error: any) {
      logger.error(`❌ Failed to send message: ${error.message}`);
      throw error;
    }
  }

  /**
   * End support session by customer
   */
  static async endSession(sessionId: string, req: any, user: any): Promise<SupportSession> {
    try {
      const session = await SupportSession.findOne({
        where: { id: sessionId, customerId: user.id, status: { [Op.in]: ["open", "active"] } }
      });
      
      if (!session) {
        throw new Error("Support session not found or cannot be closed");
      }

      await session.update({
        status: "closed",
        closedAt: new Date()
      });

      // Send Slack notification
      const host = req.headers.host || req.headers.origin || "localhost";
      const userInfo = `${user.email} (${user.firstName} ${user.lastName})`;
      
      const slackMessage = `
🔒 **CUSTOMER CLOSED SUPPORT SESSION** 🔒
• Session ID: ${sessionId}
• Customer: ${userInfo}
• Status: Session CLOSED
• Timestamp: ${new Date().toISOString()}
      `;
      
      setImmediate(async () => {
        try {
          await this.notifySlack(host, "Session Closed", slackMessage, user);
        } catch (err) {
          logger.warn(`Could not send Slack notification: ${err}`);
        }
      });

      logger.info(`✅ Customer ${user.id} closed support session: ${sessionId}`);
      return session.toJSON();
    } catch (error: any) {
      logger.error(`❌ Failed to close session: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get all customer sessions
   */
  static async getCustomerSessions(userId: string): Promise<SupportSession[]> {
    try {
      return await SupportSession.findAll({
        where: { customerId: userId },
        order: [['createdAt', 'DESC']],
        raw: true
      });
    } catch (error: any) {
      logger.error(`❌ Failed to get customer sessions: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get messages for customer session
   */
  static async getSessionMessages(sessionId: string, userId: string): Promise<SupportConversation[]> {
    try {
      // Verify session belongs to customer
      const session = await SupportSession.findOne({
        where: { id: sessionId, customerId: userId }
      });

      if (!session) {
        throw new Error("Support session not found");
      }

      return await SupportConversation.findAll({
        where: { supportSessionId: sessionId },
        order: [['createdAt', 'ASC']],
        raw: true
      });
    } catch (error: any) {
      logger.error(`❌ Failed to get session messages: ${error.message}`);
      throw error;
    }
  }

  /**
   * Submit customer satisfaction feedback
   */
  static async submitFeedback(
    sessionId: string,
    feedback: "satisfied" | "not_satisfied" | "neutral",
    comment?: string,
    req?: any,
    user?: any
  ): Promise<SupportSession> {
    try {
      const session = await SupportSession.findOne({
        where: { id: sessionId, customerId: user.id }
      });
      
      if (!session) {
        throw new Error("Support session not found or not owned by customer");
      }

      await session.update({
        feedback,
        feedbackComment: comment,
        status: "resolved",
        closedAt: new Date()
      });

      // Send Slack notification
      if (req) {
        const host = req.headers.host || req.headers.origin || "localhost";
        const userInfo = `${user.email} (${user.firstName} ${user.lastName})`;
        const feedbackEmoji = feedback === "satisfied" ? "✅" : feedback === "not_satisfied" ? "❌" : "⚪";
        
        const slackMessage = `
📝 **CUSTOMER SUBMITTED FEEDBACK** 📝
• Session ID: ${sessionId}
• Customer: ${userInfo}
• Feedback: ${feedbackEmoji} ${feedback.toUpperCase()}
${comment ? `• Comment: ${comment}` : ''}
• Status: Session RESOLVED
• Timestamp: ${new Date().toISOString()}
        `;
        
        setImmediate(async () => {
          try {
            await this.notifySlack(host, "Feedback Received", slackMessage, user);
          } catch (err) {
            logger.warn(`Could not send Slack notification: ${err}`);
          }
        });
      }

      logger.info(`✅ Customer ${user.id} submitted feedback for session: ${sessionId}`);
      return session.toJSON();
    } catch (error: any) {
      logger.error(`❌ Failed to submit feedback: ${error.message}`);
      throw error;
    }
  }
}