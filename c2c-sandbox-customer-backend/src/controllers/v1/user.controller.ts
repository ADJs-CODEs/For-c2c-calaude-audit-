import { Request, Response } from "express";
import { sanitizeUserResponse } from "../../utils/helpers";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import {
  handleForgotPassword,
  handleResetPassword,
  handleUpdateUser,
  handleValidateResetToken,
  handleGetUsersByRole,
  handleChangeUserRole,
  handleGetProfileHistory,
  handleVerifySocialFollow,
} from "../../services/user.service";
import {
  handleGetReferralSummary,
  handleGetUserReferrals,
  handleClaimReferral,
  handleSendReferralEmail,
  handleBulkUploadReferrals,
} from "../../services/referrer.service";
import { removeCachedUser } from "../../services/cache/user.cache.service";
import { RESET_PASSWORD_OTP_COOKIE_NAME } from "../../config/env";
import { verificationTokenOptions } from "../../utils/tokensOption";
import { IUserUpdate } from "../../types/user.types";
import { Role } from "../../utils/enum";
import { Profile } from "../../models/v1/profile.model";
import { Aggregator } from "../../models/v1/aggregator.model";

const logger = getServiceLogger("user-controller");

// 1. Get User Details
export const getUserData = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const token = req.authToken;

    res.apiSuccess({ user: sanitizeUserResponse(user), token: token });

    logger.info("User profile fetched");
  },
);

// 2. Forgot Password
export const forgotPassword = catchAsyncError(
  async (req: Request, res: Response) => {
    if (!req.body.email) throw new ErrorHandler("Email is required", 400);

    if (!/\S+@\S+\.\S+/.test(req.body.email))
      throw new ErrorHandler("Enter a valid email", 400);

    const { token, user } = await handleForgotPassword(req.body.email);

    res.cookie(RESET_PASSWORD_OTP_COOKIE_NAME, token, verificationTokenOptions);

    res.apiSuccess(
      { token: token, user },
      "A Password Reset One-Time-Password has been sent to your email.",
    );

    await removeCachedUser(user.id);

    logger.info("User Cached removed");
  },
);

// 3. Verify Reset Token
export const verifyResetToken = catchAsyncError(
  async (req: Request, res: Response) => {
    if (!req.body || !req.body.otp) {
      throw new ErrorHandler("OTP is required", 400);
    }

    const token = req.body.sessionId;

    if (!token) {
      throw new ErrorHandler("No session authorization token", 400);
    }

    const { user } = await handleValidateResetToken(req, token);

    res.apiSuccess(
      sanitizeUserResponse(user),
      "OTP verified successfully.",
      200,
    );
  },
);

// 4. Reset Password
export const resetPassword = catchAsyncError(
  async (req: Request, res: Response) => {
    const { user } = await handleResetPassword(req);

    res.apiSuccess(user, "Password updated successfully", 200);

    logger.info("Password reset success");
  },
);

// 5. Update User Profile
export const updateUserProfile = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const updateData: IUserUpdate = req.body;
    const host = req.headers.host || req.headers.origin || "localhost";

    const { user: updatedUser } = await handleUpdateUser(
      user.id,
      updateData,
      user.email,
      host,
    );

    res.apiSuccess(
      { user: sanitizeUserResponse(updatedUser) },
      "Profile updated successfully",
      200,
    );

    logger.info(`User profile updated: ${user.id}`);
  },
);

// 6. Get Users by Role (e.g., COACH)
export const getUsersByRole = catchAsyncError(
  async (req: Request, res: Response) => {
    const { role } = req.params;

    if (!role) {
      throw new ErrorHandler("Role is required", 400);
    }

    const users = await handleGetUsersByRole(role);

    res.apiSuccess(
      { users, count: users.length },
      `Users with role '${role}' retrieved successfully`,
      200,
    );

    logger.info(`Retrieved ${users.length} users with role: ${role}`);
  },
);

// 7. Get All Coaches
export const getAllCoaches = catchAsyncError(
  async (req: Request, res: Response) => {
    const users = await handleGetUsersByRole(Role.COACH);

    res.apiSuccess(
      { users, count: users.length },
      "Coaches retrieved successfully",
      200,
    );

    logger.info(`Retrieved ${users.length} coaches`);
  },
);

// 8. Change User Role
export const changeUserRole = catchAsyncError(
  async (req: Request, res: Response) => {
    const { userId } = req.params;
    const { role } = req.body;
    const adminUser = req.user;
    const host = req.headers.host || req.headers.origin || "localhost";

    if (!userId) {
      throw new ErrorHandler("User ID is required", 400);
    }

    if (!role) {
      throw new ErrorHandler("New role is required", 400);
    }

    const updatedUser = await handleChangeUserRole(
      userId,
      role,
      adminUser.email,
      host,
    );

    res.apiSuccess(
      { user: sanitizeUserResponse(updatedUser) },
      `User role changed to '${role}' successfully`,
      200,
    );

    logger.info(`User ${userId} role changed to ${role} by ${adminUser.email}`);
  },
);

// 9. Get Referral Summary
export const getReferralSummary = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;

    const summary = await handleGetReferralSummary(user.id);

    res.apiSuccess(summary, "Referral summary retrieved successfully", 200);

    logger.info(`Referral summary fetched for user: ${user.id}`);
  },
);

// 10. Get All User Referrals
export const getUserReferrals = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;

    const referrals = await handleGetUserReferrals(user.id);

    res.apiSuccess(
      { referrals, count: referrals.length },
      "Referrals retrieved successfully",
      200,
    );

    logger.info(`Retrieved ${referrals.length} referrals for user: ${user.id}`);
  },
);

// 11. Claim Referral
export const claimReferral = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const host = req.headers.host || req.headers.origin || "localhost";

    const result = await handleClaimReferral(user.id, req.body, host);

    res.apiSuccess(result, result.message, 200);

    logger.info(`Referral claimed by user: ${user.id}`);
  },
);

// 12. Send Referral Email
export const sendReferralEmail = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const host = req.headers.host || req.headers.origin || "localhost";

    const result = await handleSendReferralEmail(user.id, req.body, host);

    res.apiSuccess(result, result.message, 200);

    logger.info(`Referral email sent by user: ${user.id}`);
  },
);

// 13. Bulk Upload Referrals
export const bulkUploadReferrals = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const host = req.headers.host || req.headers.origin || "localhost";
    const referrals = req.body.referrals;

    if (!Array.isArray(referrals) || referrals.length === 0) {
      throw new ErrorHandler("Referrals array is required", 400);
    }

    const result = await handleBulkUploadReferrals(user.id, referrals, host);

    res.apiSuccess(result, result.message, 200);

    logger.info(`Bulk referrals uploaded by user: ${user.id}`);
  },
);

// 14. Get Profile History
export const getProfileHistory = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const { page = 1, limit = 20, type } = req.query;

    const history = await handleGetProfileHistory(
      user.id,
      Number(page),
      Number(limit),
      type as string | undefined,
    );

    res.apiSuccess(history, "Profile history retrieved successfully", 200);

    logger.info(`Profile history fetched for user: ${user.id}`);
  },
);

// 15. Get Profile Aggregators
export const getProfileAggregators = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user.id;

    const user = req.user;

    const profile = await Profile.findOne({ where: { userId, name: "primary" } });

    if (!profile) {
      return res.apiSuccess({ aggregators: [] }, "No aggregators found", 200);
    }

    const links: any[] = profile.aggregators || [];

    const populated = await Promise.all(
      links.map(async (link) => {
        const agg = await Aggregator.findByPk(link.aggregatorId, {
          attributes: ["id", "name", "picture", "isEnabled", "config"],
        });
        return { ...link, aggregator: agg ? agg.toJSON() : null };
      })
    );

    const aggregators = populated.map((item) => ({
      ...item,
      email: user.email,
    }));

    res.apiSuccess({ aggregators }, "Aggregators retrieved successfully", 200);

    logger.info(`Aggregators fetched for user: ${userId}`);
  },
);

// 16. Verify Social Follow
export const verifySocialFollow = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;

    const { user: updatedUser } = await handleVerifySocialFollow(user.id);

    res.apiSuccess(
      { user: sanitizeUserResponse(updatedUser) },
      "Social follow verified successfully",
      200,
    );

    logger.info(`Social follow verified for user: ${user.id}`);
  },
);
