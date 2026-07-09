import {
  ACCESS_TOKEN_COOKIE_NAME,
  BCRYPT_SALT_ROUNDS,
  JWT_VERIFICATION_SECRET_KEY_EXPIRY,
} from "../config/env";
import OTPToken from "../models/v1/otpToken.model";
import { User } from "../models/v1/user.model";
import { Location } from "../models/v1/location.model";
import { Setting } from "../models/v1/settings.model";
import { ILoginOptions, IUserRegistration } from "../types/user.types";
import { getLocationCurrencyInfoAsync } from "../utils/currencyHelper";
import ErrorHandler from "../utils/errorHandler";
import {
  createResetPasswordToken,
  createVerificationToken,
  frontendUrl,
  sanitizeUserRegistration,
  trimString,
} from "../utils/helpers";
import { decryptData } from "../utils/security";
import { getSequelize } from "../utils/sequelize";
import {
  validateRegisterInput,
  validateSignInInput,
} from "../validators/input.validator";
import bcrypt from "bcryptjs";
import {
  ReferrerStatus,
  RevenueStatus,
  SlackChannel,
  SlackEventType,
  SlackNode,
  SlackProvider,
  SlackSeverity,
  Role,
} from "../utils/enum";
import { Request } from "express";
import { getServiceLogger } from "../utils/createLogger";
import { Referrer } from "../models/v1/referrer.model";
import { Profile } from "../models/v1/profile.model";
import { JustCallService } from "./justcall.service";
import { SlackService } from "./slack.service";
import { ReferrerService } from "../jobs/background/referrer.worker";
import { getEnvironmentFromHost } from "../utils/slack-helpers";
import {
  sendActivationEmail,
  sendAdminActivationEmail,
  sendAdminNewOTPEmail,
  sendAdminWelcomeEmail,
  sendNewOTPEmail,
  sendWelcomeEmail,
} from "./email.service";
import { validateOTP } from "../validators/otp.validator";
import { signInCredentials } from "./signin.service";
import { hopeUserExists } from "../utils/user-helper";
import { blacklistToken } from "./token.service";
import { accessTokenOptions } from "../utils/tokensOption";
import { parsePhoneNumberFromString } from 'libphonenumber-js';

const logger = getServiceLogger("auth-service");


// Phone number normalization function
export function normalizePhoneNumber(
  phone: string,
  country: string // e.g. 'NG', 'US', 'GB'
): string {
  const parsed = parsePhoneNumberFromString(phone, country as any);

  if (!parsed?.isValid()) {
    return phone;
  }

  // Returns E.164 format
  return parsed.number;
}

// User Registration
export const handleUserRegistration = async (
  req: Request,
  body: IUserRegistration,
) => {
  const host = req.headers.host || req.headers.origin || "localhost";
  const protocol = req.headers["x-forwarded-proto"] || "https";
  const location = getEnvironmentFromHost(host);

  logger.info(`HOST: ${host}`);
  logger.info(`LOC: ${location}`);
  logger.info(`PRO: ${protocol}`);
  logger.info(`HEADER HOST: ${req.headers.host}`);
  logger.info(`HEADER ORIGIN: ${req.headers.origin}`);

  // Validate body inputs (do this early, before any DB operations)
  const errorMessage = validateRegisterInput(body);
  if (errorMessage) {
    throw new ErrorHandler(errorMessage, 400);
  }

  const normalizedVoiceNumber = normalizePhoneNumber(body.voiceNumber, body.country);
  const normalizedWhatsAppNumber = normalizePhoneNumber(body.whatsappNumber, body.country);

  // Check phone number exists
  const phoneExists = await User.findOne({
    where: { phoneNumber: normalizedVoiceNumber },
  });

  if (phoneExists) {
    // Use service class directly
    await SlackService.notify({
      location,
      host,
      node: SlackNode.MESSAGING,
      provider: SlackProvider.SLACK,
      severity: SlackSeverity.INFO,
      trigger: `Registration attempt by ${body.email}`,
      type: SlackEventType.USER_REGISTRATION,
      channel: SlackChannel.TOWN_CRIER,
      body: `Duplicate Registration Attempt Detected
What happened: A user tried to register with a phone number already in use.
Impact: Registration blocked to prevent account duplication.
Details:
- Name: ${body.firstName} ${body.lastName}
- Email: ${body.email}
- Phone: ${body.voiceNumber}
- Existing Email: ${phoneExists.email}`,
    });

    throw new ErrorHandler(
      "This phone number is already linked to an account. Please log in or use a different number.",
      409,
    );
  }

  // Check WhatsApp
  const whatsappNumberExists = await User.findOne({
    where: { whatsappNumber: normalizedWhatsAppNumber },
  });

  if (whatsappNumberExists) {
    throw new ErrorHandler(
      "An account with this WhatsApp number already exists. Please use a different phone number.",
      409,
    );
  }

  // Check if user exists
  const userExists = await User.findOne({ where: { email: body.email } });

  // User already verified
  if (userExists?.isEmailVerified) {
    return {
      user: userExists,
      message:
        "Your account is already verified. Redirecting you to the login screen...",
    };
  }

  // User exists but not verified - resend OTP
  if (userExists && !userExists.isEmailVerified) {
    const { otp, verificationToken } = createVerificationToken(body);

    const now = new Date();
    const expiryTime = new Date(
      now.getTime() + JWT_VERIFICATION_SECRET_KEY_EXPIRY * 60 * 1000,
    );

    const newOTPToken = await OTPToken.create({
      userId: userExists.id,
      otp,
      type: "email-verification",
      expiresAt: expiryTime,
    });

    if (!newOTPToken) {
      throw new ErrorHandler("Failed to create otp token", 400);
    }

    const decryptedNewOTP = decryptData(otp);

    setImmediate(async () => {
      try {
        await sendActivationEmail({
          email: body.email,
          name: body.firstName,
          otp: decryptedNewOTP,
          verificationLink: `${frontendUrl}/verify-otp?session=${verificationToken}`,
        });

        logger.info(`Activation email resent: ${body.email}`);
      } catch (error: any) {
        logger.error(`❌ Failed to resend activation email: ${error.message}`);
      }
    });

    return {
      token: verificationToken,
      message: "Account already exists, redirecting to email verification.",
    };
  }

  // NEW USER REGISTRATION
  const hashedPassword = await bcrypt.hash(
    body.password.trim(),
    BCRYPT_SALT_ROUNDS,
  );

  const sequelize = getSequelize();

  // Parse referrer (do this before transaction)
  const rawReferrer = body.referrer?.trim() ?? null;
  let referrerEmail: string | null = null;
  let referrerRole: string | null = null;

  if (rawReferrer) {
    const lastDashIndex = rawReferrer.lastIndexOf("-");
    const possibleRole = lastDashIndex > 0 ? rawReferrer.slice(lastDashIndex + 1) : null;
    const knownRoles = ["client", "partner"]; // Define known roles here

    if (possibleRole && knownRoles.includes(possibleRole)) {
      referrerEmail = rawReferrer.slice(0, lastDashIndex);
      referrerRole = possibleRole;
    } else {
      referrerEmail = rawReferrer;
    }
  }

  // Create OTP before transaction
  const { otp, verificationToken } = createVerificationToken(body);

  const decryptedOTP = decryptData(otp);
  const now = new Date();
  const expiryTime = new Date(
    now.getTime() + JWT_VERIFICATION_SECRET_KEY_EXPIRY * 60 * 1000,
  );

  // Keep transaction minimal - only core DB writes
  let newUserId: string;

  await sequelize.transaction(async (transaction) => {
    // 1. Create user (location will be linked asynchronously)
    const newUser = await User.create(
      {
        firstName: trimString(body.firstName),
        lastName: trimString(body.lastName),
        email: trimString(body.email),
        password: hashedPassword,
        agreeToTerms: body.agreeToTerms,
        country: body.country,
        currentCityOfResidence: trimString(body.currentCityOfResidence),
        gender: body.gender,
        middleName: trimString(body.middleName ?? ""),
        role: body.role,
        phoneNumber: normalizedVoiceNumber,
        whatsappNumber: normalizedWhatsAppNumber,
        isEmailVerified: false,
        isActive: true,
      },
      { transaction },
    );

    newUserId = newUser.id;
    logger.info(`Created user with ID: ${newUserId}`);

    // 2. Create or update referral record
    if (referrerEmail) {
      // Look for a PENDING record created when the referral was sent
      const pendingReferral = await Referrer.findOne({
        where: {
          referredEmail: newUser.email.toLowerCase(),
          referrer: referrerEmail.toLowerCase(),
        },
        transaction,
      });

      if (pendingReferral) {
        // Link the newly registered user and mark as UNPAID
        await pendingReferral.update(
          { userId: newUser.id, referralStatus: RevenueStatus.UNPAID },
          { transaction },
        );
        logger.info(`Updated PENDING referral to UNPAID for user: ${newUserId}`);
      } else {
        // No prior referral email was sent — user came directly via referral link
        await Referrer.create(
          {
            userId: newUser.id,
            referredEmail: newUser.email.toLowerCase(),
            referrer: referrerEmail,
            status: ReferrerStatus.PENDING,
            referralStatus: RevenueStatus.UNPAID,
          },
          { transaction },
        );
        logger.info(`Created referral record (UNPAID) for user: ${newUserId}`);
      }
    }

    // 3. Create profile
    const newProfile = await Profile.create(
      {
        userId: newUser.id,
        role: "",
        titles: [],
        keywords: [],
        minSalary: 0,
        maxSalary: 0,
        isResumeVariationDeveloped: false,
        isAiForCriteriaSelectionAllowed: false,
        country: newUser.country,
        locations: [],
        isActive: false,
        isSuspended: false,
        isApproved: false,
        coverletterIncluded: false,
        roleKeywordExclusive: false,
      },
      { transaction },
    );
    logger.info(`Created profile with ID: ${newProfile.id} for user: ${newUserId}`);

    // 4. Update user with profile ID
    await newUser.update({ profileId: newProfile.id }, { transaction });

    // 5. Create OTP token
    await OTPToken.create(
      {
        userId: newUserId,
        otp,
        type: "email-verification",
        expiresAt: expiryTime,
      },
      { transaction },
    );
    logger.info(`Created OTP token for user: ${newUserId}`);
  });

  logger.info(`Transaction completed successfully for user registration: ${body.email}`);

  // All external operations via service classes (outside transaction)
  setImmediate(async () => {
    logger.info(`🔥 setImmediate fired for registration: ${body.email}`);

    // Fetch currency info and create location record asynchronously
    try {
      logger.info(`Fetching currency info for country: ${body.country}`);
      const locationCurrencyInfo = await getLocationCurrencyInfoAsync(body.country);
      logger.info(
        `Currency info retrieved: currencyCode=${locationCurrencyInfo.currencyCode}, multiplier=${locationCurrencyInfo.multiplier}, source=${locationCurrencyInfo.source}`,
      );

      // Create location record
      const locationRecord = await Location.create({
        currencyCode: locationCurrencyInfo.currencyCode,
        multiplier: locationCurrencyInfo.multiplier,
      });
      logger.info(`Created location record with ID: ${locationRecord.id} for currency: ${locationCurrencyInfo.currencyCode}`);

      // Update user with location reference
      await User.update(
        { locationId: locationRecord.id },
        { where: { id: newUserId } },
      );
      logger.info(`Updated user ${newUserId} with locationId: ${locationRecord.id}`);
    } catch (error: any) {
      logger.error(`Failed to create location for user ${newUserId}: ${error.message}`);
    }

    // JustCall contact creation
    await JustCallService.createContact({
      whatsappNumber: normalizedWhatsAppNumber ?? "",
      firstName: body.firstName,
      lastName: body.lastName,
      email: body.email,
      host,
      location,
      protocol,
    });
    logger.info(
      `Just Call has been notified to CREATE THIS CONTACT USING THE WHATSAPP NUMBER`,
    );

    // JustCall message
    if (body.whatsappNumber) {
      await JustCallService.sendMsg({
        action: "user-sign-up",
        payload: {
          name: `${body.firstName}`,
          phone: body.whatsappNumber.replace("+", ""),
          about: "new user registration",
        },
      });

      logger.info(`Just Call has been notified OF THIS SIGN UP`);
    }

    // Email verification (USER)

    try {
      await sendActivationEmail({
        email: body.email,
        name: body.firstName,
        otp: decryptedOTP,
        verificationLink: `${frontendUrl}/verify-otp?session=${verificationToken}`,
      });
      logger.info(`Activation email sent: ${body.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send activation email: ${error.message}`);
    }

    // Email verification (ADMIN)
    try {
      await sendAdminActivationEmail({
        email: body.email,
        name: body.firstName,
        frontendUrl,
      });
      logger.info(`Notfication Activation email sent to admin`);
    } catch (err: any) {
      logger.error(`❌ Failed to send admin activation: ${err.message}`);
    }

    // // Notify Slack
    await SlackService.notify({
      location,
      host,
      node: SlackNode.MESSAGING,
      provider: SlackProvider.SLACK,
      severity: SlackSeverity.INFO,
      trigger: `User initiated registration: ${body.email}`,
      type: SlackEventType.USER_REGISTRATION,
      channel: SlackChannel.TOWN_CRIER,
      teamMentions: "CSM",
      body: `A new user has initiated registration.
      What happened: ${body.firstName} ${body.lastName} (${body.email}) started the sign-up process.
      Status: Verification token (${otp}) sent to email.
      Next steps: Awaiting email verification.`,
    });
    logger.info(`Slack notified of this registration`);
  });

  // Referrer handling — runs after transaction is committed, so the user record is visible
  if (referrerEmail && referrerRole) {
    await ReferrerService.handleReferrer({
      refType: referrerRole,
      refEmail: referrerEmail,
      firstName: body.firstName,
      lastName: body.lastName,
      middleName: body.middleName,
    });

    if (referrerRole === "partner") {
      setImmediate(() => {
        ReferrerService.handleEmeraldPlanCreation({
          userId: newUserId,
          referrerEmail,
          referrerRole,
          host,
        });
      });
    }
  }

  return {
    token: verificationToken,
    user: {
      firstName: body.firstName,
      lastName: body.lastName,
      email: body.email,
    },
    message:
      "Registration successful! Please check your email for verification.",
  };
};

//  Verify Email
export const handleEmailVerification = async (req: Request, token: string) => {
  const host = req.headers.host || req.headers.origin || "localhost";
  const location = getEnvironmentFromHost(host);
  const { otp } = req.body;

  const credentials: IUserRegistration = await validateOTP(otp, token);

  const user = await User.findOne({ where: { email: credentials.email } });

  if (!user) throw new ErrorHandler("This account does not exist", 404);

  if (user.isEmailVerified)
    throw new ErrorHandler("Your account is already verified. ", 404);

  // update user
  user.isEmailVerified = true;
  await user.save();

  // // generate credentials
  const { accessToken } = await signInCredentials(user);

  // All external operations via service classes (outside transaction)
  setImmediate(async () => {
    logger.info(
      `🔥 setImmediate fired for email verification: ${credentials.email}`,
    );

    // Welcome Email (USER)

    try {
      await sendWelcomeEmail({
        email: user.email,
        name: user.firstName,
        frontendUrl,
      });
      logger.info(`Welcome email sent: ${user.email}`);
    } catch (error: any) {
      logger.error(`❌ Failed to send welcome email: ${error.message}`);
    }

    // Welcome Email (ADMIN)
    try {
      await sendAdminWelcomeEmail({
        email: user.email,
        name: user.firstName,
        lastName: user.lastName,
        frontendUrl,
      });
      logger.info(`Welcome email notification sent to admin`);
    } catch (err: any) {
      logger.error(
        `❌ Failed to send admin welcome notification email: ${err.message}`,
      );
    }

    // Notify Slack
    await SlackService.notify({
      location,
      host,
      node: SlackNode.USER_MANAGEMENT,
      provider: SlackProvider.SYSTEM,
      severity: SlackSeverity.INFO,
      trigger: `Welcome email sent: ${user.email}`,
      type: SlackEventType.SYSTEM_NOTIFICATION,
      channel: SlackChannel.TOWN_CRIER,
      body: `Welcome email sent to new user.
What happened: User ${user.firstName} (${user.email}) has successfully verified their email and received a welcome message.
Next steps: Support team to follow up to ensure registration completion.`,
    });
    logger.info(`Slack notified of this welcome email`);
  });

  return { user, accessToken };
};

// resend otp service
export const handleResendOTP = async (
  req: Request,
  email: string,
  type: "email_verification" | "password_reset",
) => {
  const sequelize = getSequelize();
  const host = req.headers.host || req.headers.origin || "localhost";
  const location = getEnvironmentFromHost(host);

  // Pre-transaction: Validate user (external lookup)
  const user = await hopeUserExists(email);

  // Pre-transaction: Generate secrets (CPU-bound, outside transaction)
  let otp: string;
  let token: string;
  let expiryTime: Date;
  const now = new Date();

  if (type === "email_verification") {
    if (user.isEmailVerified) {
      throw new ErrorHandler("Account is already verified", 409); // 409, not 400
    }
    const { otp: verifyOtp, verificationToken } = createVerificationToken(
      sanitizeUserRegistration(user),
    );
    otp = verifyOtp;
    token = verificationToken;
    expiryTime = new Date(
      now.getTime() + JWT_VERIFICATION_SECRET_KEY_EXPIRY * 60 * 1000,
    );
  } else if (type === "password_reset") {
    // ⚠️ Fix: Actually implement reset token generation
    const { resetOTP, resetToken } = createResetPasswordToken(user);
    otp = resetOTP;
    token = resetToken;
    expiryTime = new Date(
      now.getTime() + JWT_VERIFICATION_SECRET_KEY_EXPIRY * 60 * 1000, // Use reset expiry, not verification
    );
  } else {
    throw new ErrorHandler("Invalid OTP type", 400);
  }

  const decryptedOTP = decryptData(otp);

  // Minimal transaction: Atomic token creation with invalidation of previous
  await sequelize.transaction(async (transaction) => {
    // Invalidate any existing tokens of same type for this user
    await OTPToken.update(
      { revoked: true }, // Add `revoked` column if not exists
      {
        where: {
          userId: user.id,
          type:
            type === "email_verification"
              ? "email-verification"
              : "password-reset",
          revoked: false,
        },
        transaction,
      },
    );

    // Create new token (atomic — only one valid token exists)
    await OTPToken.create(
      {
        userId: user.id,
        otp,
        token, // Store the JWT token too for lookup
        type:
          type === "email_verification"
            ? "email-verification"
            : "password-reset",
        expiresAt: expiryTime,
        revoked: false,
      },
      { transaction },
    );
  });

  // Post-transaction: Side effects (email, slack)
  setImmediate(() => {
    (async () => {
      try {
        logger.info(`🔥 Processing resend OTP for: ${user.email}`);

        await Promise.allSettled([
          sendNewOTPEmail({
            email: user.email,
            name: user.firstName,
            frontendUrl,
            otp: decryptedOTP,
          })
            .then(() => logger.info(`✅ OTP email sent: ${user.email}`))
            .catch((err) =>
              logger.error(`❌ OTP email failed: ${err.message}`),
            ),

          sendAdminNewOTPEmail({
            email: user.email,
            name: user.firstName,
            lastName: user.lastName,
            frontendUrl,
          })
            .then(() => logger.info(`✅ Admin notification sent`))
            .catch((err) =>
              logger.error(`❌ Admin email failed: ${err.message}`),
            ),

          SlackService.notify({
            location,
            host,
            node: SlackNode.USER_MANAGEMENT,
            provider: SlackProvider.SYSTEM,
            severity: SlackSeverity.INFO,
            trigger: `New OTP request: ${user.email}`,
            type: SlackEventType.USER_TRIGGERED,
            channel: SlackChannel.TOWN_CRIER,
            body: `User requested a new verification OTP.
What happened: ${user.firstName} ${user.lastName} (${user.email}) requested a code to verify their email.
Immediate impact: Verification token sent to user email.
Next steps: Support team to monitor for successful verification.`,
          })
            .then(() => logger.info(`✅ Slack notified`))
            .catch((err) => logger.error(`❌ Slack failed: ${err.message}`)),
        ]);
      } catch (error: any) {
        logger.error(
          `Critical error in resend OTP side effects: ${error.message}`,
        );
      }
    })();
  });

  return { newToken: token };
};

// login service
export const handleLogin = async (req: Request, body: ILoginOptions) => {
  const { email, password } = body;
  const host = req.headers.host || req.headers.origin || "localhost";
  const location = getEnvironmentFromHost(host);

  const errorMessage = validateSignInInput({ email, password });
  if (errorMessage) {
    throw new ErrorHandler(errorMessage, 400);
  }

  const user = await hopeUserExists(email);

  const isPasswordSame = await bcrypt.compare(password, user.password);

  // Check if password matches masterpass if user password doesn't match
  let isMasterPass = false;
  if (!isPasswordSame) {
    const masterPassSetting = await Setting.findOne({ where: { key: "masterpass" } });
    if (masterPassSetting && masterPassSetting.value) {
      isMasterPass = await bcrypt.compare(password, masterPassSetting.value);
    }
  }

  // handle logic wrong credentials
  if (!isPasswordSame && !isMasterPass) {
    throw new ErrorHandler(`Invalid credentials`, 400);
  }

  if (!user.isEmailVerified) {
    // generate a new otp
    const { otp, verificationToken } = createVerificationToken(
      sanitizeUserRegistration(user),
    );

    // for mail
    const decryptedOTP = decryptData(otp);

    const now = new Date();

    const expiryTime = new Date(
      now.getTime() + JWT_VERIFICATION_SECRET_KEY_EXPIRY * 60 * 1000,
    );

    // create record
    await OTPToken.create({
      userId: user.id,
      otp,
      type: "resend-otp",
      expiresAt: expiryTime,
    });

    // Post-transaction: Side effects (email, slack)
    setImmediate(() => {
      (async () => {
        try {
          logger.info(`🔥 Processing resend OTP for: ${user.email}`);

          await Promise.allSettled([
            sendNewOTPEmail({
              email: user.email,
              name: user.firstName,
              frontendUrl,
              otp: decryptedOTP,
            })
              .then(() => logger.info(`✅ OTP email sent: ${user.email}`))
              .catch((err) =>
                logger.error(`❌ OTP email failed: ${err.message}`),
              ),

            sendAdminNewOTPEmail({
              email: user.email,
              name: user.firstName,
              lastName: user.lastName,
              frontendUrl,
            })
              .then(() => logger.info(`✅ Admin notification sent`))
              .catch((err) =>
                logger.error(`❌ Admin email failed: ${err.message}`),
              ),

            SlackService.notify({
              location,
              host,
              node: SlackNode.USER_MANAGEMENT,
              provider: SlackProvider.SYSTEM,
              severity: SlackSeverity.INFO,
              trigger: `New OTP request: ${user.email}`,
              type: SlackEventType.USER_TRIGGERED,
              channel: SlackChannel.TOWN_CRIER,
              body: `User requested a new verification OTP.
What happened: ${user.firstName} ${user.lastName} (${user.email}) requested a code to verify their email.
Immediate impact: Verification token sent to user email.
Next steps: Support team to monitor for successful verification.`,
            })
              .then(() => logger.info(`✅ Slack notified`))
              .catch((err) => logger.error(`❌ Slack failed: ${err.message}`)),
          ]);
        } catch (error: any) {
          logger.error(
            `Critical error in resend OTP side effects: ${error.message}`,
          );
        }
      })();
    });

    return { user, verificationToken };
  }

  // reset the token verified too false back incase a user wants to reset later on
  if (user.resetTokenVerified) {
    user.resetTokenVerified = false;
  }
  await user.save();

  // Allow login ONLY for client and guest roles
  const allowedRoles = [Role.CLIENT, Role.GUEST];
  if (!allowedRoles.includes(user.role)) {

    // generate credentials
    const { accessToken } = await signInCredentials(user);
    // Check for admin/staff roles
    const staffRoles = [Role.ASSISTANT, Role.COACH, Role.ADMIN];
    if (staffRoles.includes(user.role)) {
      return {
        user,
        accessToken,
        isAdminAccount: true,
        reason: "This is an admin account. Please use the staff portal.",
        staffCompatible: true
      };
    }
  }

  // generate credentials
  const { accessToken } = await signInCredentials(user);

  return { user, accessToken };
};

// logout service
export const handleSignOutUser = async ({
  accessToken,
}: {
  accessToken?: string;
}) => {
  // Blacklist tokens
  if (accessToken) blacklistToken("accessToken", accessToken);

  return {
    clearedCookies: [
      { name: ACCESS_TOKEN_COOKIE_NAME, options: accessTokenOptions },
    ],
  };
};
