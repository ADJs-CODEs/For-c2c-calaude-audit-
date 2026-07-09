import { Job } from "bullmq";
import { getServiceLogger } from "../../utils/createLogger";
import { getJustCallClient } from "../../config/justCall";
import { JustCallJobPayload } from "../../types/justcall.types";
import { SlackService } from "../../services/slack.service";
import {
  SlackEventType,
  SlackNode,
  SlackProvider,
  SlackSeverity,
  SlackChannel,
} from "../../utils/enum";
import { JCTrigger } from "../../models/v1/jctrigger.model";
import { getConnectedRedis } from "../../config/redis";
import crypto from "crypto";

const logger = getServiceLogger("justcall-worker");

// Helper to validate and clean phone number
const validateAndCleanPhone = (
  phone: string,
): { isValid: boolean; cleanNumber: string } => {
  if (!phone) return { isValid: false, cleanNumber: "" };

  // Remove all non-digit and non-plus characters
  let cleaned = phone.replace(/[^\d+]/g, "");

  // Ensure only one plus at the beginning
  const hasPlus = cleaned.startsWith("+");
  if (hasPlus) {
    cleaned = "+" + cleaned.substring(1).replace(/\+/g, "");
  } else {
    cleaned = cleaned.replace(/\+/g, "");
    if (cleaned) cleaned = "+" + cleaned;
  }

  // Validate length (E.164 standard: 8-15 digits after +)
  const numberWithoutPlus = cleaned.substring(1);
  const isValid =
    numberWithoutPlus.length >= 8 && numberWithoutPlus.length <= 15;

  return { isValid, cleanNumber: cleaned };
};

// Helper to send Slack notifications for JustCall operations
const sendJustCallSlackNotification = async (
  email: string,
  firstName: string,
  lastName: string,
  phoneNumber: string,
  message: string, // Add message parameter
  subject: string, // Add subject parameter
  host: string,
  status: "created" | "exists" | "failed" | "invalid_phone",
  error?: string,
  contactId?: string,
): Promise<void> => {
  setImmediate(async () => {
    try {
      const fullName = `${firstName} ${lastName}`.trim();
      const messagePreview =
        message.length > 500 ? message.substring(0, 500) + "..." : message;

      let body = "";
      let trigger = "";
      let severity = SlackSeverity.INFO;
      let eventType = SlackEventType.PROFILE_UPDATE;

      switch (status) {
        case "created":
          trigger = "JustCall contact created";
          body =
            `✅ JustCall contact created successfully.\n` +
            `Contact: ${fullName} (${email})\n` +
            `Phone: ${phoneNumber}\n` +
            `Subject: ${subject}\n` +
            `Message: ${messagePreview}\n` +
            `Immediate impact: Contact is now available in JustCall for WhatsApp messaging.`;
          break;

        case "exists":
          trigger = "JustCall contact already exists";
          body =
            `ℹ️ JustCall contact already exists.\n` +
            `Contact: ${fullName} (${email})\n` +
            `Phone: ${phoneNumber}\n` +
            `Subject: ${subject}\n` +
            `Message: ${messagePreview}\n` +
            `Contact ID: ${contactId || "N/A"}\n` +
            `Immediate impact: No action needed - contact already synced.`;
          break;

        case "invalid_phone":
          trigger = "JustCall contact creation skipped - invalid phone";
          severity = SlackSeverity.ERROR;
          eventType = SlackEventType.ERROR_ALERT;
          body =
            `⚠️ JustCall contact creation skipped due to invalid phone number.\n` +
            `Contact: ${fullName} (${email})\n` +
            `Phone: ${phoneNumber || "Not provided"}\n` +
            `Subject: ${subject}\n` +
            `Message: ${messagePreview}\n` +
            `Immediate impact: Contact not synced to JustCall.\n` +
            `Next steps: User needs to provide a valid international phone number (e.g., +1234567890).`;
          break;

        case "failed":
          trigger = "JustCall contact creation failed";
          severity = SlackSeverity.ERROR;
          eventType = SlackEventType.ERROR_ALERT;
          body =
            `❌ JustCall contact creation failed.\n` +
            `Contact: ${fullName} (${email})\n` +
            `Phone: ${phoneNumber}\n` +
            `Subject: ${subject}\n` +
            `Message: ${messagePreview}\n` +
            `Error: ${error || "Unknown error"}\n` +
            `Immediate impact: Contact not synced to JustCall. WhatsApp messaging may be affected.\n` +
            `Next steps: Manual sync required.`;
          break;
      }

      await SlackService.notify({
        host,
        node: SlackNode.TELEPHONY,
        provider: SlackProvider.JUSTCALL,
        severity,
        trigger,
        type: eventType,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: status === "failed" ? "CSM" : undefined,
        body,
      });

      logger.info(
        `[JustCallSlackNotification] ${status} notification sent for ${email}`,
      );
    } catch (slackError) {
      logger.error(
        `[JustCallSlackNotification] Failed to send Slack notification: ${slackError}`,
      );
    }
  });
};

export const justCallProcessor = async (job: Job<JustCallJobPayload>) => {
  const client = getJustCallClient();
  const redis = await getConnectedRedis();

  switch (job.data.type) {
    case "trigger": {
      const { action, payload } = job.data;

      const triggers = await JCTrigger.findAll();
      const triggerAction = triggers.find(
        (t) => t.trigger.toLowerCase().trim() === action?.toLowerCase().trim(),
      );

      if (!triggerAction) {
        logger.warn(`No active trigger found for action: "${action}"`);
        return;
      }

      logger.info(`Trigger found for action: ${triggerAction.trigger}`);

      const message = {
        name: payload?.name,
        phone: payload?.phone,
        template: triggerAction.template,
      };

      const messageHash = crypto
        .createHash("sha256")
        .update(JSON.stringify(message))
        .digest("hex");
      const dedupKey = `msg_dedup:${messageHash}`;

      const isNew = await redis?.set(dedupKey, "1", "EX", 600, "NX");
      if (!isNew) {
        logger.warn(`Duplicate message detected, skipping: ${action}`);
        return;
      }

      try {
        await client.post("/texts/send", message);
        logger.info(`JustCall message sent → ${payload?.phone}`);
      } catch (error) {
        logger.error(`Failed to send JustCall message:`, error);
        throw error;
      }
      break;
    }

    case "create-contact": {
      const { user } = job.data;

      try {
        // Validate phone number
        const { isValid, cleanNumber } = validateAndCleanPhone(
          user.whatsappNumber || "",
        );

        if (!isValid || !cleanNumber) {
          logger.error(
            `Invalid phone number for ${user.email}: ${user.whatsappNumber}`,
          );

          await sendJustCallSlackNotification(
            user.email,
            user.firstName,
            user.lastName,
            user.whatsappNumber || "",
            user.message || "No message provided",
            user.subject || "No subject",
            user.host,
            "invalid_phone",
          );

          return;
        }

        const contactNumber = cleanNumber.replace("+", "");

        // Check if contact already exists by email
        logger.info(`Checking if contact exists for email: ${user.email}`);
        const searchResponse = await client.get("/contacts", {
          params: { email: user.email },
        });

        const existingContacts = searchResponse.data?.data || [];

        if (existingContacts.length > 0) {
          const contactId = existingContacts[0].id;
          logger.info(
            `Contact already exists for ${user.email} (ID: ${contactId}), skipping creation`,
          );

          await sendJustCallSlackNotification(
            user.email,
            user.firstName,
            user.lastName,
            cleanNumber,
            user.message || "No message provided",
            user.subject || "No subject",
            user.host,
            "exists",
            undefined,
            contactId,
          );

          return;
        }

        // Create new contact
        logger.info(`Creating new contact for ${user.email}`);
        await client.post("/contacts", {
          contact_number: contactNumber,
          first_name: user.firstName,
          last_name: user.lastName || "",
          email: user.email,
        });

        logger.info(`Contact created successfully → ${user.email}`);

        await sendJustCallSlackNotification(
          user.email,
          user.firstName,
          user.lastName,
          cleanNumber,
          user.message || "No message provided",
          user.subject || "No subject",
          user.host,
          "created",
        );
      } catch (error: any) {
        logger.error(`Failed to create contact for ${user.email}:`, {
          error: error.message,
          response: error.response?.data,
          status: error.response?.status,
        });

        await sendJustCallSlackNotification(
          user.email,
          user.firstName,
          user.lastName,
          user.whatsappNumber || "",
          user.message || "No message provided",
          user.subject || "No subject",
          user.host,
          "failed",
          error.message,
        );
      }
      break;
    }

    case "update-contact": {
      const { user } = job.data;

      try {
        logger.warn(
          `JustCall API does not support contact updates. Update skipped for ${user.email}`,
        );

        await SlackService.notify({
          host: user.host,
          node: SlackNode.TELEPHONY,
          provider: SlackProvider.JUSTCALL,
          severity: SlackSeverity.ERROR,
          trigger: `JustCall contact update attempted for ${user.email}`,
          type: SlackEventType.ERROR_ALERT,
          channel: SlackChannel.TOWN_CRIER,
          body:
            `⚠️ Contact update skipped - JustCall API doesn't support updates.\n` +
            `What happened: Attempted to update contact for ${user.email} but JustCall API doesn't support contact updates.\n` +
            `Immediate impact: Contact information not updated in JustCall.\n` +
            `Next steps: Contact would need to be manually updated in JustCall dashboard if needed.`,
        });

        return; // Don't throw
      } catch (error: any) {
        logger.error(`Update contact failed for ${user.email}:`, error);

        await SlackService.notify({
          host: user.host,
          node: SlackNode.TELEPHONY,
          provider: SlackProvider.JUSTCALL,
          severity: SlackSeverity.ERROR,
          trigger: `JustCall contact update for ${user.email}`,
          type: SlackEventType.ERROR_ALERT,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          body:
            `❌ Failed to update contact on JustCall.\n` +
            `What failed: JustCall contact update for ${user.email}.\n` +
            `Error: ${error.message}\n` +
            `Immediate impact: User contact details not synced to JustCall.\n` +
            `Next steps: Manual sync required.`,
        });

        // Don't throw to prevent retries
      }
      break;
    }

    default:
      logger.warn(`Unknown JustCall job type received`);
  }
};
