import { Request } from "express";
import { getQueue } from "../config/bullMQ";
import { JustCallJobPayload } from "../types/justcall.types";
import { getServiceLogger } from "../utils/createLogger";
import { SlackLocation } from "../utils/enum";

const logger = getServiceLogger("justcall-service");

export const JUSTCALL_QUEUE = "justcall";

// --- Job type definitions ---

export class JustCallService {
  static async sendMsg({
    action,
    payload,
  }: {
    action: string;
    payload: { name: string; phone: string; about?: string };
  }): Promise<void> {
    await getQueue(JUSTCALL_QUEUE).add("trigger", {
      type: "trigger",
      action,
      payload,
    } satisfies JustCallJobPayload);

    logger.info(
      `JustCall job queued → action: "${action}" for ${payload.phone}`,
    );
  }

  static async createContact(user: {
    whatsappNumber: string;
    firstName: string;
    lastName: string;
    email: string;
    message?: string; // Add message field
    subject?: string; // Add subject field
    location?: SlackLocation;
    host: string;
    protocol?: string | string[];
  }): Promise<void> {
    await getQueue(JUSTCALL_QUEUE).add("create-contact", {
      type: "create-contact",
      user,
    } satisfies JustCallJobPayload);

    logger.info(`Create contact job queued → ${user.email}`);
  }

  static async updateContact(user: {
    email: string;
    whatsappNumber?: string;
    phoneNumber?: string;
    firstName?: string;
    lastName?: string;
    location?: SlackLocation;
    host: string;
  }): Promise<void> {
    await getQueue(JUSTCALL_QUEUE).add("update-contact", {
      type: "update-contact",
      user,
    } satisfies JustCallJobPayload);

    logger.info(`Update contact job queued → ${user.email}`);
  }
}
