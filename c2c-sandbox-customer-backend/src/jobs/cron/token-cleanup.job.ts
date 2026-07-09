import cron from "node-cron";
import { getServiceLogger } from "../../utils/createLogger";
import { cleanupExpiredTokens } from "../../services/token.service";
import { recordCronJobRun } from "../../services/health.service";

const logger = getServiceLogger("token-cleanup-job");

export function createTokenCleanUpJob() {
  const job = cron.schedule("*/7 * * * *", async () => {
    logger.warn("Checking for expired tokens...");
    try {
      await cleanupExpiredTokens();
      recordCronJobRun("token-cleanup", true);
    } catch (error) {
      recordCronJobRun("token-cleanup", false, (error as Error).message);
    }
  });

  return job;
}
