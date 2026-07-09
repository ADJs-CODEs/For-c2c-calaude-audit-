import { Request, Response } from "express";
import ErrorHandler from "../../utils/errorHandler";
import catchAsyncError from "../../utils/catchAsyncError";
import { contactStorage } from "../../services/contact-storage.service";
import { JustCallService } from "../../services/justcall.service";
import { getServiceLogger } from "../../utils/createLogger";
import { SlackService } from "../../services/slack.service";
import {
  SlackEventType,
  SlackNode,
  SlackProvider,
  SlackSeverity,
  SlackChannel,
} from "../../utils/enum";

const logger = getServiceLogger("contact-controller");

/**
 * Send Slack notification for contact creation
 */
const sendContactSlackNotification = async (
  firstName: string,
  lastName: string,
  email: string,
  phone: string,
  subject: string,
  message: string,
  host: string,
  status: "success" | "queued" | "failed",
  error?: string,
): Promise<void> => {
  // Use setImmediate to avoid blocking the response
  setImmediate(async () => {
    try {
      const fullName = `${firstName} ${lastName}`.trim();
      const hasPhone = phone && phone.trim();
      const messagePreview =
        message.length > 500 ? message.substring(0, 500) + "..." : message;

      let body = "";
      let trigger = "";
      let severity = SlackSeverity.INFO;
      let eventType = SlackEventType.PROFILE_UPDATE;

      switch (status) {
        case "success":
          trigger = "Contact form submitted successfully";
          body =
            `✅ New contact received from ${fullName} (${email}).\n` +
            `Subject: ${subject}\n` +
            `${hasPhone ? `Phone: ${phone}\n` : ""}` +
            `Message: ${messagePreview}\n` +
            `Immediate impact: Contact saved to database and JustCall queue initiated.`;
          break;

        case "queued":
          trigger = "Contact queued for JustCall sync";
          body =
            `📝 Contact form submission queued for ${fullName} (${email}).\n` +
            `Subject: ${subject}\n` +
            `${hasPhone ? `Phone: ${phone}\n` : ""}` +
            `Message: ${messagePreview}\n` +
            `Immediate impact: Contact saved to database. JustCall sync will be processed asynchronously.`;
          break;

        case "failed":
          trigger = "Contact submission failed";
          severity = SlackSeverity.ERROR;
          eventType = SlackEventType.ERROR_ALERT;
          body =
            `❌ Contact submission failed for ${fullName} (${email}).\n` +
            `Subject: ${subject}\n` +
            `${hasPhone ? `Phone: ${phone}\n` : ""}` +
            `Message: ${messagePreview}\n` +
            `Error: ${error || "Unknown error"}\n` +
            `Immediate impact: Contact information may not have been saved properly.`;
          break;
      }

      await SlackService.notify({
        node: SlackNode.MESSAGING,
        provider: SlackProvider.SYSTEM,
        severity,
        trigger,
        type: eventType,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: status === "failed" ? "CSM" : undefined,
        body,
        host,
      });

      logger.info(
        `[ContactSlackNotification] ${status} notification sent for ${email}`,
      );
    } catch (slackError) {
      logger.error(
        `[ContactSlackNotification] Failed to send Slack notification: ${slackError}`,
      );
    }
  });
};

export const createContact = catchAsyncError(
  async (req: Request, res: Response) => {
    const { firstName, lastName, email, phone, subject, message, company } =
      req.body;

    // Validate required fields
    if (!firstName || !email || !subject || !message) {
      throw new ErrorHandler("Please fill in all required fields", 400);
    }

    const host = req.headers.host || req.headers.origin || "localhost";
    const protocol =
      req.headers["x-forwarded-proto"] || req.protocol || "https";

    try {
      // Save contact to database
      await contactStorage.create({
        firstName,
        lastName,
        email,
        phone,
        subject,
        message,
        company,
      });

      logger.info(`Contact saved to database for ${email}`);

      // Queue JustCall contact creation (non-blocking)
      try {
        await JustCallService.createContact({
          whatsappNumber: phone || "",
          firstName,
          lastName: lastName || "",
          email,
          message, // Pass the message
          subject, 
          host: String(host),
          protocol: String(protocol),
        });

        logger.info(`JustCall contact creation queued for ${email}`);

        // Send queued notification with message
        await sendContactSlackNotification(
          firstName,
          lastName,
          email,
          phone,
          subject,
          message,
          String(host),
          "queued",
        );
      } catch (justCallError) {
        // Log error but don't fail the request
        logger.error(
          `Failed to queue JustCall contact creation for ${email}: ${justCallError}`,
        );

        // Send success notification with message (contact saved, but JustCall queue failed)
        await sendContactSlackNotification(
          firstName,
          lastName,
          email,
          phone,
          subject,
          message,
          String(host),
          "success",
        );
      }

      // Send success response
      return res.apiSuccess(
        null,
        "Message received! We will get back to you shortly.",
      );
    } catch (error: any) {
      // Send failure Slack notification with message
      await sendContactSlackNotification(
        firstName,
        lastName,
        email,
        phone,
        subject,
        message,
        String(host),
        "failed",
        error.message,
      );

      // Re-throw error to be handled by error handler
      throw error;
    }
  },
);

export const getContacts = catchAsyncError(
  async (_req: Request, res: Response) => {
    const contacts = await contactStorage.findAll();
    return res.apiSuccess(contacts, "Contacts retrieved");
  },
);

export const getContactStats = catchAsyncError(
  async (_req: Request, res: Response) => {
    const stats = await contactStorage.getStats();
    return res.apiSuccess(stats, "Stats retrieved");
  },
);
