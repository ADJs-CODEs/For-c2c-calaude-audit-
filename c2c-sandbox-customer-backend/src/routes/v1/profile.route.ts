import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  deferSession,
  waiveSession,
  notifyAdmin,
} from "../../controllers/v1/profile.controller";

const profileRouterV1 = Router();

// AUTH MIDDLEWARE
profileRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// Protected routes
profileRouterV1.post("/profile/defer-session", deferSession);
profileRouterV1.post("/profile/waive-session", waiveSession);

/**
 * @openapi
 * /v1/profile/notify-admin:
 *   post:
 *     tags:
 *       - Profile
 *     summary: Notify admin of criteria acceptance
 *     description: |
 *       Sends an email to the admin team and a confirmation email to the authenticated user
 *       when they submit their criteria acceptance. Also fires a Slack notification.
 *       The response is returned immediately; emails and Slack run in the background.
 *     operationId: notifyAdmin
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               Notifydata:
 *                 type: object
 *                 description: Criteria details to include in the notification emails
 *                 example: { "jobTitle": "Software Engineer", "location": "Sydney" }
 *               id:
 *                 type: string
 *                 description: Optional reference ID
 *                 example: "abc123"
 *               status:
 *                 type: string
 *                 description: Optional status value
 *                 example: "accepted"
 *     responses:
 *       '200':
 *         description: Notification triggered successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SuccessResponse'
 *             example:
 *               success: true
 *               message: "Admin notification successful."
 *               statusCode: 200
 *               data: {}
 *       '401':
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
profileRouterV1.post("/profile/notify-admin", notifyAdmin);

export default profileRouterV1;