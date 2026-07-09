import { Job } from "bullmq";
import { getServiceLogger } from "../../utils/createLogger";
import { getQueue } from "../../config/bullMQ";
import { createAccreditedUserProfile } from "../../services/referrer.service";
import { User } from "../../models/v1/user.model";

const logger = getServiceLogger("accredited-worker");

export const ACCREDITED_QUEUE = "accredited";

interface AccreditedJobPayload {
  type: "create-profile";
  user: User;
}

export class AccreditedService {
  static async createProfile(
    data: Omit<AccreditedJobPayload, "type">,
  ): Promise<void> {
    await getQueue(ACCREDITED_QUEUE).add("create-profile", {
      type: "create-profile",
      ...data,
    } satisfies AccreditedJobPayload);

    logger.info(
      `Accredited profile job queued → ${data.user.role}: ${data.user.id}`,
    );
  }
}

export const accreditedProcessor = async (job: Job<AccreditedJobPayload>) => {
  const { user } = job.data;

  await createAccreditedUserProfile(user);

  logger.info(`Accredited profile created → ${user.role}: ${user.id}`);
};
