import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  handleCreateOrder,
  handleGetOrderDetails,
  handleCaptureOrder,
  handleGetUserSubscriptions,
} from "../../controllers/v1/paypal.controller";

const paypalRouterV1 = Router();

// AUTH MIDDLEWARE - All routes require authentication
paypalRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

/**
 * @openapi
 * /v1/paypal/create-order:
 *   post:
 *     tags:
 *       - PayPal
 *     summary: Create a PayPal order
 *     description: |
 *       Creates a PayPal order for purchasing a feature/plan.
 *       
 *       **Authentication Required:** This endpoint requires a valid access token.
 *       
 *       The order will be created with status "awaiting_payment" and saved to the database.
 *       A Slack notification will be sent to the paid-sub channel.
 *     operationId: createPayPalOrder
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreatePayPalOrderRequest'
 *           example:
 *             amount: "299.99"
 *             currency: "AUD"
 *             featureId: "123e4567-e89b-12d3-a456-426614174000"
 *     responses:
 *       '200':
 *         description: PayPal order created successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         orderId:
 *                           type: string
 *                           description: PayPal order ID
 *                         plan:
 *                           $ref: '#/components/schemas/Plan'
 *                         orderData:
 *                           type: object
 *                           description: Full PayPal order response
 *       '400':
 *         description: Bad request - Missing required fields
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       '401':
 *         description: Unauthorized - No valid token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       '404':
 *         description: Feature not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
paypalRouterV1.post("/create-order", handleCreateOrder);

/**
 * @openapi
 * /v1/paypal/order/{orderId}:
 *   get:
 *     tags:
 *       - PayPal
 *     summary: Get PayPal order details
 *     description: |
 *       Retrieves the details of a PayPal order and the associated plan from the database.
 *       
 *       **Authentication Required:** This endpoint requires a valid access token.
 *     operationId: getPayPalOrderDetails
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     parameters:
 *       - name: orderId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *         description: PayPal order ID
 *         example: "5O190127TN364715T"
 *     responses:
 *       '200':
 *         description: Order details retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         orderData:
 *                           type: object
 *                           description: PayPal order details
 *                         plan:
 *                           $ref: '#/components/schemas/Plan'
 *       '400':
 *         description: Order ID is required
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       '401':
 *         description: Unauthorized - No valid token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
paypalRouterV1.get("/order/:orderId", handleGetOrderDetails);

/**
 * @openapi
 * /v1/paypal/capture-order:
 *   post:
 *     tags:
 *       - PayPal
 *     summary: Capture a PayPal order
 *     description: |
 *       Captures payment for a PayPal order and activates the plan.
 *
 *       **Authentication Required:** This endpoint requires a valid access token.
 *
 *       This will update the plan status, add the feature to the user's account,
 *       and send confirmation notifications.
 *     operationId: capturePayPalOrder
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - orderId
 *             properties:
 *               orderId:
 *                 type: string
 *                 description: PayPal order ID to capture
 *           example:
 *             orderId: "5O190127TN364715T"
 *     responses:
 *       '200':
 *         description: Payment captured successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         plan:
 *                           $ref: '#/components/schemas/Plan'
 *                         user:
 *                           $ref: '#/components/schemas/User'
 *                         captureData:
 *                           type: object
 *                           description: PayPal capture response
 *       '400':
 *         description: Bad request - Missing order ID
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       '401':
 *         description: Unauthorized - No valid token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
paypalRouterV1.post("/capture-order", handleCaptureOrder);

/**
 * @openapi
 * /v1/paypal/subscriptions:
 *   get:
 *     tags:
 *       - PayPal
 *     summary: Get user subscribed features
 *     description: |
 *       Retrieves all features the authenticated user has subscribed for.
 *
 *       **Authentication Required:** This endpoint requires a valid access token.
 *
 *       Returns a list of plans with their associated features, including active and expired subscriptions.
 *     operationId: getUserSubscriptions
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       '200':
 *         description: User subscriptions retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         plans:
 *                           type: array
 *                           items:
 *                             allOf:
 *                               - $ref: '#/components/schemas/Plan'
 *                               - type: object
 *                                 properties:
 *                                   feature:
 *                                     $ref: '#/components/schemas/Feature'
 *                         totalSubscriptions:
 *                           type: integer
 *                           description: Total number of subscriptions
 *                         activeSubscriptions:
 *                           type: integer
 *                           description: Number of active subscriptions
 *       '401':
 *         description: Unauthorized - No valid token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
paypalRouterV1.get("/subscriptions", handleGetUserSubscriptions);

export default paypalRouterV1;
