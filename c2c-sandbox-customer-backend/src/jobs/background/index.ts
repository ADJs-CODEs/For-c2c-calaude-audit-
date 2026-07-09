import { emailProcessor } from "./emailWorker";
import { getServiceLogger } from "../../utils/createLogger";
import { USE_REDIS } from "../../config/env";
import { createWorker, registerProcessor } from "../../config/bullMQ";
import { justCallProcessor } from "./justcall.worker";
import { slackProcessor } from "./slack.worker";
import { referralProcessor } from "./referrer.worker";
import { accreditedProcessor } from "./accredit.worker";

const logger = getServiceLogger("background-jobs");

const workerConfigs = [
  { name: "email", processor: emailProcessor },
  { name: "justcall", processor: justCallProcessor },
  { name: "slack", processor: slackProcessor },
  { name: "referral", processor: referralProcessor },
  { name: "accredited", processor: accreditedProcessor },
];

export const initializeBullMQWorkers = () => {
  if (USE_REDIS !== "true") {
    logger.warn("⚠️ Redis disabled, skipping BullMQ worker initialization");
    return;
  }

  // Register all processors first
  for (const config of workerConfigs) {
    registerProcessor(config.name, config.processor);
  }

  // Create workers for all queues
  for (const config of workerConfigs) {
    createWorker(config.name, config.processor);
  }

  logger.info(`✅ BullMQ: ${workerConfigs.length} worker(s) initialized`);
};
