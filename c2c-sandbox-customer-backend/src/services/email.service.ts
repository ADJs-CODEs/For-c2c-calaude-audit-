import path from "path";
import { sendMail } from "../config/sendGrid";
import { TEAM_EMAIL } from "../config/env";
import { name } from "ejs";

const mailDirectory = path.resolve(__dirname, "../views/emails");

interface DeploymentSuccessEmailOptions {
  email: string;
  appName: string;
  environment: "rat" | "iat" | "sit" | "uat" | "prod";
  commitSha: string;
  commitMessage: string;
  deployedBy: string;
  duration: string; // e.g. "1m 42s"
  deploymentUrl: string;
  logsUrl: string;
  timestamp?: string; // defaults to now
}

export const sendDeploymentSuccessEmail = async (
  options: DeploymentSuccessEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `✅ ${options.appName} deployed to ${options.environment}`,
    templateName: "deployment-success.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      timestamp: options.timestamp ?? new Date().toUTCString(),
      currentYear: new Date().getFullYear(),
    },
  });
};

interface DeploymentFailureEmailOptions {
  email: string;
  appName: string;
  environment: string;
  errorMessage: string;
}

export const sendDeploymentFailureEmail = async (
  options: DeploymentFailureEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `❌ ${options.appName} deployment failed on ${options.environment}`,
    templateName: "deployment-failure.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      timestamp: new Date().toUTCString(),
      currentYear: new Date().getFullYear(),
    },
  });
};

interface ActivationEmailOptions {
  name: string;
  email: string;
  otp: string;
  verificationLink: string;
}

export const sendActivationEmail = async (
  options: ActivationEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `Activate Your Account`,
    templateName: "activation.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface NewReferralEmailOptions {
  name: string;
  email: string;
  refName: string;
  frontendUrl: string;
}

export const sendNewReferralEmail = async (
  options: NewReferralEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `New Invitee Alert`,
    templateName: "new-referral-alert.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface AdminActivationEmailOptions {
  name: string;
  email: string;
  frontendUrl: string;
}

export const sendAdminActivationEmail = async (
  options: AdminActivationEmailOptions,
): Promise<void> => {
  await sendMail({
    email: TEAM_EMAIL,
    subject: `New User Registration: Action Required`,
    templateName: "admin-activation.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface WelcomeEmailOptions {
  name: string;
  email: string;
  frontendUrl: string;
}

export const sendWelcomeEmail = async (
  options: WelcomeEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `Welcome Email`,
    templateName: "welcome-email.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};
interface AdminWelcomeEmailOptions {
  name: string;
  lastName: string;
  email: string;
  frontendUrl: string;
}

export const sendAdminWelcomeEmail = async (
  options: AdminWelcomeEmailOptions,
): Promise<void> => {
  await sendMail({
    email: TEAM_EMAIL,
    subject: `${options.name} ${options.lastName} Welcome to CVtoCAREER`,
    templateName: "admin-welcome-email.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface NewOTPEmailOptions {
  name: string;
  email: string;
  frontendUrl: string;
  otp: string;
}

export const sendNewOTPEmail = async (
  options: NewOTPEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `New OTP Token`,
    templateName: "new-otp.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface AdminNewOTPEmailOptions {
  name: string;
  lastName: string;
  email: string;
  frontendUrl: string;
}

export const sendAdminNewOTPEmail = async (
  options: AdminNewOTPEmailOptions,
): Promise<void> => {
  await sendMail({
    email: TEAM_EMAIL,
    subject: `${options.name} ${options.lastName} New OTP Token`,
    templateName: "admin-new-otp.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface PasswordResetEmailOptions {
  name: string;
  email: string;
  frontendUrl: string;
  otp: string;
}

export const sendPasswordResetEmail = async (
  options: PasswordResetEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `Request for Password Change`,
    templateName: "reset-password.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface TermsConditionsEmailOptions {
  name: string;
  email: string;
  planName: string;
  validityPeriod: string;
  frontendUrl: string;
  pdfAttachment: {
    filename: string;
    content: string; // base64 encoded PDF
    type: string;
  };
}

export const sendTermsConditionsEmail = async (
  options: TermsConditionsEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `Terms & Conditions - ${options.planName}`,
    templateName: "terms-conditions.ejs",
    templateDir: mailDirectory,
    templateData: {
      name: options.name,
      planName: options.planName,
      validityPeriod: options.validityPeriod,
      frontendUrl: options.frontendUrl,
      currentYear: new Date().getFullYear(),
    },
    attachments: [
      {
        filename: options.pdfAttachment.filename,
        content: options.pdfAttachment.content,
        type: options.pdfAttachment.type || "application/pdf",
        disposition: "attachment",
      },
    ],
  });
};

interface SendReferralEmailOptions {
  email: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  referrerName: string;
  referralLink: string;
  frontendUrl: string;
}

export const sendReferralInvitationEmail = async (
  options: SendReferralEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `${options.referrerName} invites you to join CVtoCAREER`,
    templateName: "referral-invitation.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface ReferralClaimedEmailOptions {
  email: string;
  name: string;
  claimedUserName: string;
  frontendUrl: string;
}

export const sendReferralClaimedEmail = async (
  options: ReferralClaimedEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `Your referral has been claimed!`,
    templateName: "referral-claimed.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface DeferSessionEmailOptions {
  email: string;
  name: string;
}

export const sendDeferSessionTeamEmail = async (
  options: DeferSessionEmailOptions,
): Promise<void> => {
  await sendMail({
    email: TEAM_EMAIL as string,
    subject: `Session Deferral Notification`,
    templateName: "defer-session-team.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

export const sendDeferSessionClientEmail = async (
  options: DeferSessionEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `Your Coaching Session Has Been Deferred`,
    templateName: "defer-session-client.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

export const sendWaiveSessionTeamEmail = async (
  options: DeferSessionEmailOptions,
): Promise<void> => {
  await sendMail({
    email: TEAM_EMAIL as string,
    subject: `Waive Session with Coach Notification`,
    templateName: "waive-session-team.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface MissingInfoAdminEmailOptions {
  clientName: string;
  clientEmail: string;
  infoType: string;
  updatedValue: string;
  requestedById: string;
}

export const sendMissingInfoUpdatedAdminEmail = async (
  options: MissingInfoAdminEmailOptions,
): Promise<void> => {
  await sendMail({
    email: TEAM_EMAIL as string,
    subject: `Client Missing Information Updated: ${options.clientName}`,
    templateName: "admin-missing-info-updated.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface MissingInfoClientEmailOptions {
  clientName: string;
  clientEmail: string;
  infoType: string;
}

export const sendMissingInfoUpdatedClientEmail = async (
  options: MissingInfoClientEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.clientEmail,
    subject: `Your information has been received`,
    templateName: "client-missing-info-confirmed.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

// Accept Sample Result Emails

interface AcceptSampleAdminEmailOptions {
  clientName: string;
  clientEmail: string;
}

export const sendAcceptSampleAdminEmail = async (
  options: AcceptSampleAdminEmailOptions,
): Promise<void> => {
  await sendMail({
    email: TEAM_EMAIL,
    subject: `${options.clientName} Sample Result Acceptance`,
    templateName: "accept-sample-admin.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

// Contest Sample Result Emails

interface ContestSampleAdminEmailOptions {
  clientName: string;
  clientEmail: string;
}

export const sendContestSampleAdminEmail = async (
  options: ContestSampleAdminEmailOptions,
): Promise<void> => {
  await sendMail({
    email: TEAM_EMAIL,
    subject: `${options.clientName} Contest Sample Result`,
    templateName: "contest-sample-admin.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface ContestSampleClientEmailOptions {
  firstName: string;
  email: string;
}

export const sendContestSampleClientEmail = async (
  options: ContestSampleClientEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `Contest Sample Result`,
    templateName: "contest-sample-client.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

// Criteria Acceptance Emails

interface AdminCriteriaAcceptanceEmailOptions {
  clientName: string;
  clientEmail: string;
  details?: any;
  adminLink: string;
}

export const sendAdminCriteriaAcceptanceEmail = async (
  options: AdminCriteriaAcceptanceEmailOptions,
): Promise<void> => {
  await sendMail({
    email: TEAM_EMAIL,
    subject: `Criteria Acceptance from ${options.clientName}`,
    templateName: "admin-criteria-acceptance.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface ClientCriteriaAcceptanceEmailOptions {
  firstName: string;
  email: string;
  details?: any;
}

export const sendClientCriteriaAcceptanceEmail = async (
  options: ClientCriteriaAcceptanceEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `Criteria Acceptance Updated`,
    templateName: "client-criteria-acceptance.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

// Session Booking Emails

interface BookSessionClientEmailOptions {
  email: string;
  clientName: string;
  coachName: string;
  sessionType: string;
  sessionId: string;
  startTime: string;
  endTime: string;
  timezone: string;
  meetingLink: string;
}

export const sendBookSessionClientEmail = async (
  options: BookSessionClientEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `Your Coaching Session is Confirmed`,
    templateName: "book-session-client.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface BookSessionCoachEmailOptions {
  email: string;
  coachName: string;
  clientName: string;
  clientEmail: string;
  sessionType: string;
  sessionId: string;
  startTime: string;
  endTime: string;
  timezone: string;
  meetingLink: string;
}

export const sendBookSessionCoachEmail = async (
  options: BookSessionCoachEmailOptions,
): Promise<void> => {
  await sendMail({
    email: options.email,
    subject: `New Session Booked with You`,
    templateName: "book-session-coach.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};

interface BookSessionTeamEmailOptions {
  clientName: string;
  clientEmail: string;
  coachName: string;
  coachEmail: string;
  sessionType: string;
  sessionId: string;
  startTime: string;
  endTime: string;
  timezone: string;
  meetingLink: string;
}

export const sendBookSessionTeamEmail = async (
  options: BookSessionTeamEmailOptions,
): Promise<void> => {
  await sendMail({
    email: TEAM_EMAIL,
    subject: `New Session Booked: ${options.clientName} with ${options.coachName}`,
    templateName: "book-session-team.ejs",
    templateDir: mailDirectory,
    templateData: {
      ...options,
      currentYear: new Date().getFullYear(),
    },
  });
};
