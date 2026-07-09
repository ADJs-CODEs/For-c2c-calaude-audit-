import { Job } from "bullmq";
import { getServiceLogger } from "../../utils/createLogger";
import {
  sendActivationEmail,
  sendAdminActivationEmail,
  sendNewReferralEmail,
  sendReferralInvitationEmail,
  sendReferralClaimedEmail,
} from "../../services/email.service";
import { getFullName } from "../../utils/helpers";

const logger = getServiceLogger("email-worker");

export const EMAIL_QUEUE = "email";

// --- Job type definitions ---
interface VerificationEmailPayload {
  type: "verification";
  user: { firstName: string; lastName: string; email: string };
  otp: string;
  url: string;
}

// --- Job type definitions ---
interface AdminActivationEmailPayload {
  type: "adminActivation";
  user: { firstName: string; email: string };
  frontendUrl: string;
}

interface WelcomeEmailPayload {
  type: "welcome";
  user: { firstName: string; lastName: string; email: string };
}

interface ResetEmailPayload {
  type: "reset";
  user: { firstName: string; lastName: string; email: string };
  url: string;
}

interface NewReferrerEmailPayload {
  type: "newRef";
  user: { firstName: string; email: string };
  refName: string;
  frontendUrl: string;
  contactusUrl: string;
}

interface SendReferralEmailPayload {
  type: "sendReferral";
  referral: {
    firstName: string;
    lastName: string;
    middleName?: string;
    email: string;
    phoneNumber: string;
  };
  referrer: {
    name: string;
    email: string;
  };
  referralLink: string;
  frontendUrl: string;
}

interface ReferralClaimedEmailPayload {
  type: "referralClaimed";
  user: {
    name: string;
    email: string;
  };
  claimedUser: string;
  frontendUrl: string;
}

type EmailJobPayload =
  | VerificationEmailPayload
  | WelcomeEmailPayload
  | ResetEmailPayload
  | AdminActivationEmailPayload
  | NewReferrerEmailPayload
  | SendReferralEmailPayload
  | ReferralClaimedEmailPayload;

// --- Worker ---

// Replace with this ✅
export const emailProcessor = async (job: Job<EmailJobPayload>) => {
  logger.info(
    `📨 emailProcessor called — job: ${job.id}, type: ${job.data.type}`,
  );
  const { type } = job.data;

  switch (type) {
    case "verification": {
      const { user, otp, url } = job.data;
      await sendActivationEmail({
        email: user.email,
        name: user.firstName,
        otp,
        verificationLink: url,
      });
      logger.info(`Activation email sent to guest: ${user.email}`);
      break;
    }

    case "newRef": {
      const { user, frontendUrl, refName } = job.data;
      await sendNewReferralEmail({
        email: user.email,
        name: user.firstName,
        refName,
        frontendUrl,
      });
      logger.info(`New Invitee alert sent to referrer: ${user.email}`);
      break;
    }

    case "adminActivation": {
      const { user, frontendUrl } = job.data;
      await sendAdminActivationEmail({
        email: user.email,
        name: user.firstName,
        frontendUrl,
      });
      logger.info(`Notfication Activation email sent to admin`);
      break;
    }

    case "sendReferral": {
      const { referral, referrer, referralLink, frontendUrl } = job.data;
      await sendReferralInvitationEmail({
        email: referral.email,
        firstName: referral.firstName,
        lastName: referral.lastName,
        middleName: referral.middleName,
        referrerName: referrer.name,
        referralLink,
        frontendUrl,
      });
      logger.info(`Referral invitation email sent to: ${referral.email}`);
      break;
    }

    case "referralClaimed": {
      const { user, claimedUser, frontendUrl } = job.data;
      await sendReferralClaimedEmail({
        email: user.email,
        name: user.name,
        claimedUserName: claimedUser,
        frontendUrl,
      });
      logger.info(`Referral claimed notification sent to: ${user.email}`);
      break;
    }

    case "welcome":
      logger.info(`Welcome email sent`);
      break;
    case "reset":
      logger.info(`Password reset email sent`);
      break;
    default:
      logger.warn(`Unknown email job type received`);
  }
};
