import { User } from "../models/v1/user.model";
import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { getCachedUser, setCachedUser } from "./cache/user.cache.service";
import { hopeUserExists, hopeUserIdExists } from "../utils/user-helper";
import {
  createResetPasswordToken,
  frontendUrl,
  sanitizeUserResponse,
} from "../utils/helpers";
import {
  BCRYPT_SALT_ROUNDS,
  JWT_VERIFICATION_SECRET_KEY_EXPIRY,
} from "../config/env";
import OTPToken from "../models/v1/otpToken.model";
import { decryptData } from "../utils/security";
import { sendPasswordResetEmail } from "./email.service";
import { getSequelize } from "../utils/sequelize";
import { Op } from "sequelize";
import { Request } from "express";
import { validateOTP } from "../validators/otp.validator";
import { IUser } from "../types/user.types";
import { blacklistToken } from "./token.service";
import { validatePasswordStrength } from "../validators/password.validator";
import bcrypt from "bcryptjs";
import { IUserUpdate } from "../types/user.types";
import { SlackService } from "./slack.service";
import {
  SlackChannel,
  SlackEventType,
  SlackNode,
  SlackProvider,
  SlackSeverity,
  Role,
} from "../utils/enum";
import { getEnvironmentFromHost } from "../utils/slack-helpers";
import { JustCallService } from "./justcall.service";
import { getJustCallClient, getJustCallClientV1 } from "../config/justCall";
import { Application } from "../models/v1/application.model";
import { Session } from "../models/v1/session.model";
import { InterviewPrepQuestionAnswer } from "../models/v1/interview-prep.model";
import { Profile } from "../models/v1/profile.model";
import { progressValues } from "../utils/user-progress-processor";

const logger = getServiceLogger("user-service");

export const handleGetUserInfo = async (userId: string) => {
  if (!userId) {
    throw new ErrorHandler("Invalid user ID.", 400);
  }

  let user: User | null = await getCachedUser(userId);

  if (user) logger.info("User fetched from REDIS");

  if (!user) {
    user = await hopeUserIdExists(userId);

    setCachedUser(userId, user);
  }

  return { user };
};

/**
 * Verify social media follow for a user and update progress to SOCIAL_FOLLOW_VERIFIED
 */
export const handleVerifySocialFollow = async (userId: string): Promise<{ user: any }> => {
  const user = await hopeUserIdExists(userId);
  
  // Only update if current progress is lower than SOCIAL_FOLLOW_VERIFIED
  const validProgressOrder = Object.values(progressValues);
  const socialFollowIndex = validProgressOrder.indexOf(progressValues.SOCIAL_FOLLOW_VERIFIED);
  const currentProgressIndex = validProgressOrder.indexOf(user.progress as any);
  
  if (currentProgressIndex < socialFollowIndex || currentProgressIndex === -1) {
    await user.update({ progress: progressValues.SOCIAL_FOLLOW_VERIFIED });
    // Invalidate cache so profile fetch returns updated progress
    await setCachedUser(userId, user);
    logger.info(`User progress updated to SOCIAL_FOLLOW_VERIFIED for user: ${userId}`);
  } else {
    // Still ensure cache is up to date
    await setCachedUser(userId, user);
  }

  return { user: sanitizeUserResponse(user) };
};

/**
 * Get profile history for a user
 * Returns applications, sessions, interview prep, and profile updates
 */
export const handleGetProfileHistory = async (
  userId: string,
  page: number = 1,
  limit: number = 20,
  type?: string,
) => {
  // Validate user exists
  await hopeUserIdExists(userId);

  const offset = (page - 1) * limit;
  const history: any = {
    applications: [],
    sessions: [],
    interviewPreps: [],
    profileUpdates: [],
    pagination: {
      page,
      limit,
      total: 0,
    },
  };

  // Fetch applications
  if (!type || type === "applications") {
    const { count: appCount, rows: applications } = await Application.findAndCountAll({
      where: { client_id: userId },
      order: [["createdAt", "DESC"]],
      limit,
      offset: type === "applications" ? offset : 0,
    });

    history.applications = applications;
    if (type === "applications") {
      history.pagination.total = appCount;
    }
  }

  // Fetch sessions
  if (!type || type === "sessions") {
    const { count: sessionCount, rows: sessions } = await Session.findAndCountAll({
      where: { clientId: userId },
      order: [["createdAt", "DESC"]],
      limit,
      offset: type === "sessions" ? offset : 0,
    });

    history.sessions = sessions;
    if (type === "sessions") {
      history.pagination.total = sessionCount;
    }
  }

  // Fetch interview prep
  if (!type || type === "interview-preps") {
    const { count: prepCount, rows: interviewPreps } = await InterviewPrepQuestionAnswer.findAndCountAll({
      where: { userId },
      order: [["createdAt", "DESC"]],
      limit,
      offset: type === "interview-preps" ? offset : 0,
    });

    history.interviewPreps = interviewPreps;
    if (type === "interview-preps") {
      history.pagination.total = prepCount;
    }
  }

  // Fetch profile updates (from profiles table)
  if (!type || type === "profile-updates") {
    const { count: profileCount, rows: profiles } = await Profile.findAndCountAll({
      where: { userId },
      order: [["updatedAt", "DESC"]],
      limit,
      offset: type === "profile-updates" ? offset : 0,
    });

    history.profileUpdates = profiles;
    if (type === "profile-updates") {
      history.pagination.total = profileCount;
    }
  }

  // If no type specified, get total counts
  if (!type) {
    const [appCount, sessionCount, prepCount, profileCount] = await Promise.all([
      Application.count({ where: { client_id: userId } }),
      Session.count({ where: { clientId: userId } }),
      InterviewPrepQuestionAnswer.count({ where: { userId } }),
      Profile.count({ where: { userId } }),
    ]);

    history.pagination.total = appCount + sessionCount + prepCount + profileCount;
    history.summary = {
      totalApplications: appCount,
      totalSessions: sessionCount,
      totalInterviewPreps: prepCount,
      totalProfiles: profileCount,
    };
  }

  return history;
};

/**
 * Get all users by role
 * @param role - The role to filter users by
 * @returns Array of users with the specified role
 */
export const handleGetUsersByRole = async (role: string): Promise<User[]> => {
  // Validate role is a valid Role enum value
  const validRoles = Object.values(Role);
  if (!validRoles.includes(role as Role)) {
    throw new ErrorHandler(
      `Invalid role. Valid roles are: ${validRoles.join(", ")}`,
      400,
    );
  }

  const users = await User.findAll({
    where: { role: role as Role },
    attributes: [
      "id",
      "uniqueId",
      "email",
      "firstName",
      "lastName",
      "middleName",
      "gender",
      "phoneNumber",
      "whatsappNumber",
      "country",
      "currentCityOfResidence",
      "role",
      "isActive",
      "isEmailVerified",
      "profilePicture",
      "createdAt",
      "updatedAt",
    ],
    order: [["createdAt", "DESC"]],
  });

  logger.info(`Retrieved ${users.length} users with role: ${role}`);

  return users;
};

/**
 * Change a user's role
 * @param userId - The ID of the user to update
 * @param newRole - The new role to assign
 * @param updatedBy - Who made the update
 * @param host - Host for notifications
 * @returns Updated user
 */
export const handleChangeUserRole = async (
  userId: string,
  newRole: string,
  updatedBy: string,
  host: string,
): Promise<User> => {
  // Validate user exists
  const user = await hopeUserIdExists(userId);

  // Validate role is a valid Role enum value
  const validRoles = Object.values(Role);
  if (!validRoles.includes(newRole as Role)) {
    throw new ErrorHandler(
      `Invalid role. Valid roles are: ${validRoles.join(", ")}`,
      400,
    );
  }

  const previousRole = user.role;

  // Update user role
  await user.update({
    role: newRole as Role,
    updatedBy,
  });

  // Invalidate cache
  await setCachedUser(userId, user);

  logger.info(`User ${userId} role changed from ${previousRole} to ${newRole}`);

  // Send Slack notification
  const location = getEnvironmentFromHost(host);

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Role change: ${user.email}`,
        type: SlackEventType.ADMIN_ACTION,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: "CSM",
        body: `User role changed successfully.
User: ${user.firstName} ${user.lastName} (${user.email})
Previous Role: ${previousRole}
New Role: ${newRole}
Changed By: ${updatedBy}
Next steps: Verify the role change was intended.`,
      });
      logger.info(`✅ Slack notification sent for role change: ${user.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });

  return user;
};

export const handleForgotPassword = async (email: string) => {
  const sequelize = getSequelize();

  // Pre-transaction: Validate user exists
  const user = await hopeUserExists(email);

  // Pre-transaction: Rate limit check (prevent abuse)
  const recentRequests = await OTPToken.count({
    where: {
      userId: user.id,
      type: "password-reset",
      createdAt: { [Op.gte]: new Date(Date.now() - 15 * 60 * 1000) }, // 15 min window
    },
  });
  if (recentRequests >= 3) {
    throw new ErrorHandler(
      "Too many reset attempts. Please try again later.",
      429,
    );
  }

  // Pre-transaction: Generate secrets (CPU-bound)
  const { resetOTP, resetToken } = createResetPasswordToken(user);
  const decryptedOTP = decryptData(resetOTP);
  const now = new Date();
  const expiryTime = new Date(
    now.getTime() + JWT_VERIFICATION_SECRET_KEY_EXPIRY * 60 * 1000, // Use reset expiry, not verification
  );

  // Atomic: Invalidate old + create new reset token
  await sequelize.transaction(async (transaction) => {
    // Invalidate any existing password reset tokens for this user
    await OTPToken.update(
      { revoked: true },
      {
        where: {
          userId: user.id,
          type: "password-reset",
          revoked: false,
        },
        transaction,
      },
    );

    // Create new token with user link
    await OTPToken.create(
      {
        userId: user.id, // ⚠️ Required for proper linking
        otp: resetOTP,
        token: resetToken, // Store for lookup validation
        type: "password-reset",
        expiresAt: expiryTime,
        revoked: false,
      },
      { transaction },
    );
  });

  // Post-transaction: Side effects (email)
  setImmediate(() => {
    (async () => {
      try {
        logger.info(`🔥 Processing password reset email for: ${email}`);

        await sendPasswordResetEmail({
          email: user.email,
          name: user.firstName,
          otp: decryptedOTP,
          frontendUrl,
        });
        logger.info(`✅ Password reset email sent: ${user.email}`);
      } catch (error: any) {
        logger.error(
          `❌ Failed to send password reset email: ${error.message}`,
        );
      }
    })();
  });

  // Return sanitized user + token
  return {
    token: resetToken,
    user: sanitizeUserResponse(user),
  };
};

export const handleValidateResetToken = async (req: Request, token: string) => {
  const { otp } = req.body;

  //  validate otp
  const credentials = await validateOTP(otp, token);

  const { email } = credentials as unknown as IUser;

  const user = await hopeUserExists(email);

  // set the user resetTokenVerified to true
  user.resetTokenVerified = true;

  await user.save();

  // blacklist that token
  blacklistToken("resetToken", token);

  return { user };
};

export const handleResetPassword = async (req: Request) => {
  const { newPassword, email } = req.body;

  //   validate password
  const errorMessage = validatePasswordStrength(newPassword);
  if (errorMessage) {
    throw new ErrorHandler(errorMessage, 400);
  }

  const user = await hopeUserExists(email);

  if (!user.resetTokenVerified) {
    throw new ErrorHandler("Session token could not be validated", 400);
  }

  // encrypt password
  const encryptedPassword = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);

  // set the user  resettoken back to false
  user.resetTokenVerified = false;

  // set the password as the new user password
  user.password = encryptedPassword;
  await user.save();

  return { user };
};

// Allowed fields for user update
const ALLOWED_UPDATE_FIELDS: (keyof IUserUpdate)[] = [
  "firstName",
  "lastName",
  "middleName",
  "gender",
  "businessName",
  "phoneNumber",
  "whatsappNumber",
  "country",
  "currentCityOfResidence",
  "profilePicture",
  "socials",
  "slackId",
  "bankName",
  "bsbCode",
  "bankAccountNo",
  "bankAccountName",
  "password",
];

export const handleUpdateUser = async (
  userId: string,
  updateData: IUserUpdate,
  updatedBy: string,
  host: string,
) => {
  // Validate user exists
  const user = await hopeUserIdExists(userId);

  // Filter only allowed fields that are provided AND actually changed
  const changedFields: string[] = [];
  const validUpdateData: Record<string, any> = {};

  for (const field of ALLOWED_UPDATE_FIELDS) {
    if (updateData[field] !== undefined) {
      // Compare with current value on user model
      let newValue = updateData[field];
      let currentValue = user[field as keyof typeof user];

      // Handle string trim comparison
      if (typeof newValue === 'string') {
        newValue = newValue.trim();
        if (typeof currentValue === 'string') {
          currentValue = currentValue.trim();
        }
      }

      // Only add if value is actually different
      if (JSON.stringify(newValue) !== JSON.stringify(currentValue)) {
        validUpdateData[field] = updateData[field];
        changedFields.push(field);
      }
    }
  }

  // Check if there's anything to update
  if (Object.keys(validUpdateData).length === 0) {
    throw new ErrorHandler("No valid fields provided for update", 400);
  }

  // Trim string fields
  if (validUpdateData.firstName) validUpdateData.firstName = validUpdateData.firstName.trim();
  if (validUpdateData.lastName) validUpdateData.lastName = validUpdateData.lastName.trim();
  if (validUpdateData.middleName) validUpdateData.middleName = validUpdateData.middleName.trim();
  if (validUpdateData.businessName) validUpdateData.businessName = validUpdateData.businessName.trim();
  if (validUpdateData.phoneNumber) validUpdateData.phoneNumber = validUpdateData.phoneNumber.trim();
  if (validUpdateData.whatsappNumber) validUpdateData.whatsappNumber = validUpdateData.whatsappNumber.trim();
  if (validUpdateData.country) validUpdateData.country = validUpdateData.country.trim();
  if (validUpdateData.currentCityOfResidence) validUpdateData.currentCityOfResidence = validUpdateData.currentCityOfResidence.trim();
  if (validUpdateData.slackId) validUpdateData.slackId = validUpdateData.slackId.trim();
  if (validUpdateData.bankName) validUpdateData.bankName = validUpdateData.bankName.trim();
  if (validUpdateData.bsbCode) validUpdateData.bsbCode = validUpdateData.bsbCode.trim();
  if (validUpdateData.bankAccountNo) validUpdateData.bankAccountNo = validUpdateData.bankAccountNo.trim();
  if (validUpdateData.bankAccountName) validUpdateData.bankAccountName = validUpdateData.bankAccountName.trim();

  // Validate and hash password if being updated
  if (validUpdateData.password) {
    const errorMessage = validatePasswordStrength(validUpdateData.password);
    if (errorMessage) {
      throw new ErrorHandler(errorMessage, 400);
    }
    validUpdateData.password = await bcrypt.hash(validUpdateData.password, BCRYPT_SALT_ROUNDS);
  }

  // Update user
  await user.update({
    ...validUpdateData,
    updatedBy,
  } as any);

  // Invalidate cache
  await setCachedUser(userId, user);

  logger.info(
    `User ${userId} updated fields: ${Object.keys(validUpdateData).join(", ")}`,
  );

  // Send Slack notification - ONLY with actual changed fields
  const location = getEnvironmentFromHost(host);
  const updatedFields = changedFields.join(", ");

  // Check if phone numbers were updated
  const phoneNumbersUpdated =
    validUpdateData.phoneNumber !== undefined ||
    validUpdateData.whatsappNumber !== undefined;

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Profile update: ${user.email}`,
        type: SlackEventType.PROFILE_UPDATE,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: "CSM",
        body: `User profile updated successfully.
What happened: ${user.firstName} ${user.lastName} (${user.email}) updated their profile.
Updated fields: ${updatedFields}
Next steps: No action required unless suspicious activity is detected.`,
      });
      logger.info(`✅ Slack notification sent for profile update: ${user.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }

    // ✅ DIRECT JUSTCALL API CALL - NO QUEUE - INSTANT UPDATE
    if (phoneNumbersUpdated) {
      try {
        const justCallClient = getJustCallClient();

        // 🔹 Normalize number
        const newNumber = (validUpdateData.whatsappNumber || user.whatsappNumber)?.replace("+", "");

        if (!newNumber) {
          logger.warn(`⚠️ No valid number for ${user.email}, skipping sync`);
          return;
        }

        // 1. 🔍 Find contact by email
        const searchByEmail = await justCallClient.get("/contacts", {
          params: { email: user.email },
        });

        const emailContacts = searchByEmail.data?.data || [];
        const currentContact = emailContacts[0];

        logger.info(`🔍 Found ${emailContacts.length} contacts by email`);

        // 2. 🔍 Check if number already exists anywhere
        const searchByNumber = await justCallClient.get("/contacts", {
          params: { contact_number: newNumber },
        });

        const numberContacts = searchByNumber.data?.data || [];
        const numberOwner = numberContacts[0];

        // 🚨 If number belongs to another contact → STOP
        if (numberOwner && currentContact && numberOwner.id !== currentContact.id) {
          logger.warn(`⚠️ Number already belongs to another contact`, {
            number: newNumber,
            existingContactId: numberOwner.id,
            currentContactId: currentContact.id,
          });
          return;
        }

        // 🧠 Build payload
        const payload = {
          contact_number: newNumber,
          first_name: validUpdateData.firstName || user.firstName,
          last_name: validUpdateData.lastName || user.lastName,
          email: user.email,
        };

        // 3. 🚀 CREATE (no contact exists)
        if (!currentContact) {
          try {
            await justCallClient.post("/contacts", payload);
            logger.info(`✅ Contact CREATED → ${user.email}`);
          } catch (error: any) {
            // Handle race condition (created elsewhere)
            if (error.response?.data?.message?.includes("already exists")) {
              logger.warn(`⚠️ Contact already exists, refetching...`);

              const retry = await justCallClient.get("/contacts", {
                params: { email: user.email },
              });

              const retryContacts = retry.data?.data || [];

              if (retryContacts.length > 0) {
                logger.info(`✅ Using existing contact after race condition`);
              } else {
                throw error;
              }
            } else {
              throw error;
            }
          }
        }

        // 4. 🔄 UPDATE (contact exists)
        else {
          const existingNumber = currentContact.contact_number?.replace("+", "");

          // ✅ Skip if nothing changed
          if (existingNumber === newNumber) {
            logger.info(`✅ Number unchanged, skipping update`);
            return;
          }

          logger.info(`➡️ Updating contact`, {
            from: existingNumber,
            to: newNumber,
          });

          await justCallClient.put("/contacts", {
            id: currentContact.id,
            ...payload,
            across_team: false, // prevent cross-team duplication issues
          });

          logger.info(`✅ Contact UPDATED → ${user.email}`);
        }

      } catch (error: any) {
        logger.error(`❌ JUSTCALL SYNC FAILED`, {
          message: error.message,
          status: error.response?.status,
          data: error.response?.data,
        });
      }
    }
   
  });

  return { user };
};
