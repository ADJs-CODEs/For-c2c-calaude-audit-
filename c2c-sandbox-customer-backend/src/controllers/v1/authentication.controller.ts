import { Request, Response } from "express";
import {
  handleEmailVerification,
  handleLogin,
  handleResendOTP,
  handleSignOutUser,
  handleUserRegistration,
} from "../../services/authentication.service";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import {
  accessTokenOptions,
  verificationTokenOptions,
} from "../../utils/tokensOption";
import {
  ACCESS_TOKEN_COOKIE_NAME,
  NODE_ENV,
  SIGN_IN_ACCESS_SECRET_KEY,
  VERIFY_OTP_COOKIE_NAME,
} from "../../config/env";
import { validateVerificationToken } from "../../validators/token.validator";
import { extractBearerToken, sanitizeUserResponse } from "../../utils/helpers";
import jwt from "jsonwebtoken";
import { JwtPayload } from "../../types/token.types";
import { decryptObjectData } from "../../utils/security";
import { IUser } from "../../types/user.types";
import { removeCachedUser } from "../../services/cache/user.cache.service";

const logger = getServiceLogger("auth-controller");

// 1. Register User
export const registerUser = catchAsyncError(
  async (req: Request, res: Response) => {
    if (!req.body) {
      throw new ErrorHandler("Request body can not be empty", 400);
    }

    const { token, user, message } = await handleUserRegistration(
      req,
      req.body,
    );

    if (token) {
      res.cookie(VERIFY_OTP_COOKIE_NAME, token, verificationTokenOptions);
    }

    res.apiSuccess(
      { token, email: user?.email ?? req.body.emaill },
      message,
      201,
    );

    if (user?.email) {
      logger.info(`User created successfully: ${user?.email}`);
    }

    return;
  },
);

// 2. Email Verification
export const emailVerification = catchAsyncError(
  async (req: Request, res: Response) => {
    if (!req.body || !req.body.otp) {
      throw new ErrorHandler("OTP is required", 400);
    }

    // Try to get token from cookie first (web), then from body (mobile)
    const verificationToken =
      req.cookies[VERIFY_OTP_COOKIE_NAME] || req.body.sessionId;

    if (!verificationToken || verificationToken === "null") {
      throw new ErrorHandler("No session authorization token", 400);
    }

    const { user, accessToken } = await handleEmailVerification(
      req,
      verificationToken,
    );

    // Clear verification token cookie
    res.clearCookie(VERIFY_OTP_COOKIE_NAME, verificationTokenOptions);

    // Set access token in httpOnly cookie
    res.cookie(ACCESS_TOKEN_COOKIE_NAME, accessToken, accessTokenOptions);

    res.apiSuccess(
      { user: sanitizeUserResponse(user), accessToken },
      "Account Verification Successful!",
    );

    logger.info("Account Verified");
    return;
  },
);

// 3. Resend OTP
export const resendOTP = catchAsyncError(
  async (req: Request, res: Response) => {
    const { email, type, sessionId } = req.body;

    if (!email || !type) {
      throw new ErrorHandler("Email is required", 400);
    }

    const verificationToken = req.cookies[VERIFY_OTP_COOKIE_NAME] || sessionId;

    if (!verificationToken) {
      throw new ErrorHandler("No session authorization token", 400);
    }

    await validateVerificationToken(verificationToken);

    // blacklist old token

    const { newToken } = await handleResendOTP(req, email, type);

    // set new token in cookie
    res.cookie(VERIFY_OTP_COOKIE_NAME, newToken, verificationTokenOptions);

    res.apiSuccess(
      { token: newToken, email },
      "A new One Time Password (OTP) has been sent to your email address.",
    );

    logger.info("New OTP sent to user");
    return;
  },
);

// 4. Login User
export const loginUser = catchAsyncError(
  async (req: Request, res: Response) => {
    const { email, password } = req.body;

    const loginResult = await handleLogin(req, {
      email,
      password,
    });

    const { user, accessToken, verificationToken, isAdminAccount, reason, staffCompatible } = loginResult;

    // Set access token in httpOnly cookie if available
    if (accessToken) {
      res.cookie(ACCESS_TOKEN_COOKIE_NAME, accessToken, accessTokenOptions);
    }

    // If you need the verification token in a cookie too
    if (verificationToken) {
      res.cookie(
        VERIFY_OTP_COOKIE_NAME,
        verificationToken,
        verificationTokenOptions,
      );
    }

    // Return full response including admin account flags
    res.apiSuccess(
      {
        user: sanitizeUserResponse(user),
        verificationToken,
        accessToken,
        isAdminAccount,
        reason,
        staffCompatible
      },
      isAdminAccount ? reason : `Welcome Back ${user.firstName}`,
    );

    logger.info("You have signed in successfully");
  },
);

// 5.  Validate session
export const validateSession = catchAsyncError(
  async (req: Request, res: Response) => {
    // Try Authorization header first (mobile), then cookie (web)
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.split(" ")[1]
      : req.cookies[ACCESS_TOKEN_COOKIE_NAME];

    if (!token) {
      return res.apiSuccess({ noToken: true, valid: false });
    }

    try {
      const decodeAccess = jwt.verify(
        token,
        SIGN_IN_ACCESS_SECRET_KEY as string,
      ) as JwtPayload;

      const decrypted = decryptObjectData(decodeAccess.data);

      if (!decrypted) {
        // Clear invalid cookie if it exists
        if (req.cookies[ACCESS_TOKEN_COOKIE_NAME]) {
          res.clearCookie(ACCESS_TOKEN_COOKIE_NAME, {
            httpOnly: true,
            secure: NODE_ENV !== "local",
            sameSite: NODE_ENV !== "local" ? "none" : "lax",
            path: "/",
          });
        }
        throw new ErrorHandler("Error decrypting token", 401);
      }

      const userData: {
        id: string;
        role: string;
        onboardingComplete: boolean;
      } = decrypted;

      logger.info("Token Decrypted:", userData.role);

      return res.apiSuccess(
        {
          valid: true,
          noToken: false,
          id: userData.id,
          role: userData.role,
          onboardingComplete: userData.onboardingComplete ?? null,
        },
        "Session is valid",
      );
    } catch (err) {
      // Token is invalid or expired - clear cookie if it exists
      if (req.cookies[ACCESS_TOKEN_COOKIE_NAME]) {
        res.clearCookie(ACCESS_TOKEN_COOKIE_NAME, {
          httpOnly: true,
          secure: NODE_ENV !== "local",
          sameSite: NODE_ENV !== "local" ? "none" : "lax",
          path: "/",
        });
      }

      logger.error("Session validation failed:", err);

      return res.apiSuccess(
        {
          noToken: true,
          valid: false,
        },
        "Invalid or expired session",
      );
    }
  },
);

// 6. Logout User
export const logoutUser = catchAsyncError(
  async (req: Request, res: Response) => {
    const loggedInUser: IUser = sanitizeUserResponse(req.user);

    const accessToken =
      req.cookies[ACCESS_TOKEN_COOKIE_NAME] ||
      extractBearerToken(req.headers.authorization);

    const { clearedCookies } = await handleSignOutUser({
      accessToken,
    });

    for (const cookie of clearedCookies) {
      res.clearCookie(cookie.name);
    }

    res.apiSuccess(null, "You have signed out successfully");

    await removeCachedUser(loggedInUser.id);

    logger.info("Cached User clear");

    logger.warn("You have signed out successfully");
  },
);
