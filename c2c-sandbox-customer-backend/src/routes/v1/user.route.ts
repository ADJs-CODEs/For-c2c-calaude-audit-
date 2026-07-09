import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import { otpSendLimiter } from "../../middlewares/rateLimiter";
import {
  forgotPassword,
  getUserData,
  resetPassword,
  updateUserProfile,
  verifyResetToken,
  getUsersByRole,
  getAllCoaches,
  changeUserRole,
  getReferralSummary,
  getUserReferrals,
  claimReferral,
  sendReferralEmail,
  bulkUploadReferrals,
  getProfileHistory,
  getProfileAggregators,
  verifySocialFollow,
} from "../../controllers/v1/user.controller";

const userRouterV1 = Router();

// Public routes
userRouterV1.post("/forgot-password", otpSendLimiter, forgotPassword);
userRouterV1.post("/verify-reset-token", verifyResetToken);
userRouterV1.patch("/reset-password", resetPassword);

// AUTH MIDDLEWARE
userRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// Protected routes
userRouterV1.get("/profile", getUserData);
userRouterV1.patch("/profile", updateUserProfile);
userRouterV1.get("/coaches", getAllCoaches);
userRouterV1.get("/role/:role", getUsersByRole);
userRouterV1.patch("/:userId/change-role", changeUserRole);

// Referral routes
userRouterV1.get("/referrals/summary", getReferralSummary);
userRouterV1.get("/referrals", getUserReferrals);
userRouterV1.post("/referrals/claim", claimReferral);
userRouterV1.post("/referrals/send", sendReferralEmail);
userRouterV1.post("/referrals/bulk-upload", bulkUploadReferrals);

// Profile history route
userRouterV1.get("/profile/history", getProfileHistory);

/**
 * @openapi
 * /v1/user/aggregators:
 *   get:
 *     tags:
 *       - User
 *     summary: Get user profile aggregators
 *     description: |
 *       Returns all job-site aggregators linked to the authenticated user's primary profile.
 *       Each item includes the aggregator details (name, picture, status) plus the user's
 *       stored credentials (username) and verification status.
 *     operationId: getProfileAggregators
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       '200':
 *         description: Aggregators retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: "Aggregators retrieved successfully"
 *                 statusCode:
 *                   type: integer
 *                   example: 200
 *                 data:
 *                   type: object
 *                   properties:
 *                     aggregators:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           aggregatorId:
 *                             type: string
 *                             format: uuid
 *                             example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
 *                           username:
 *                             type: string
 *                             example: "john.doe@example.com"
 *                           password:
 *                             type: string
 *                             example: "Xy#9kLmP2@vQ"
 *                           isVerified:
 *                             type: boolean
 *                             example: false
 *                           email:
 *                             type: string
 *                             format: email
 *                             example: "john.doe@example.com"
 *                           aggregator:
 *                             type: object
 *                             nullable: true
 *                             properties:
 *                               id:
 *                                 type: string
 *                                 format: uuid
 *                                 example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
 *                               name:
 *                                 type: string
 *                                 example: "LinkedIn"
 *                               picture:
 *                                 type: object
 *                                 example: { "url": "https://cdn.example.com/linkedin.png" }
 *                               isEnabled:
 *                                 type: boolean
 *                                 example: true
 *                               config:
 *                                 type: object
 *                                 example: {}
 *             examples:
 *               with_aggregators:
 *                 summary: User has aggregators linked
 *                 value:
 *                   success: true
 *                   message: "Aggregators retrieved successfully"
 *                   statusCode: 200
 *                   data:
 *                     aggregators:
 *                       - aggregatorId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
 *                         username: "john.doe@example.com"
 *                         password: "Xy#9kLmP2@vQ"
 *                         isVerified: false
 *                         email: "john.doe@example.com"
 *                         aggregator:
 *                           id: "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
 *                           name: "LinkedIn"
 *                           picture: { "url": "https://cdn.example.com/linkedin.png" }
 *                           isEnabled: true
 *                           config: {}
 *                       - aggregatorId: "b2c3d4e5-f6a7-8901-bcde-f12345678901"
 *                         username: "john.doe@example.com"
 *                         password: "Xy#9kLmP2@vQ"
 *                         isVerified: true
 *                         email: "john.doe@example.com"
 *                         aggregator:
 *                           id: "b2c3d4e5-f6a7-8901-bcde-f12345678901"
 *                           name: "Indeed"
 *                           picture: { "url": "https://cdn.example.com/indeed.png" }
 *                           isEnabled: true
 *                           config: {}
 *               no_aggregators:
 *                 summary: User has no aggregators linked
 *                 value:
 *                   success: true
 *                   message: "No aggregators found"
 *                   statusCode: 200
 *                   data:
 *                     aggregators: []
 *       '401':
 *         description: Unauthorized – token missing or invalid
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             example:
 *               success: false
 *               message: "Unauthorized"
 *               statusCode: 401
 */
userRouterV1.get("/aggregators", getProfileAggregators);

// Social follow verification (updates progress to SOCIAL_FOLLOW_VERIFIED)
userRouterV1.post("/verify-social-follow", verifySocialFollow);

export default userRouterV1;
