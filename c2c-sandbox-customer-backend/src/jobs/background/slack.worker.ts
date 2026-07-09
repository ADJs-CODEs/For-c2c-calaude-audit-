import { Job } from "bullmq";
import { getServiceLogger } from "../../utils/createLogger";
import { SlackJobPayload } from "../../types/slack.types";
import { sendStandardSlackNotification } from "../../utils/slack-helpers";

const logger = getServiceLogger("slack-worker");

export const SLACK_QUEUE = "slack";

export const slackProcessor = async (job: Job<SlackJobPayload>) => {
  const {
    location,
    node,
    provider,
    severity,
    trigger,
    eventType,
    body,
    channel,
    teamMentions,
  } = job.data;

  await sendStandardSlackNotification({
    location,
    node,
    provider,
    severity,
    trigger,
    type: eventType,
    body,
    channel,
    teamMentions,
  });

  logger.info(`Slack notification sent → ${trigger}`);
};
