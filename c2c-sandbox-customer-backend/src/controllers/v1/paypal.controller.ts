import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import ApiResponse from "../../utils/apiResponse";
import { createPayPalOrder, getPayPalOrderDetails, handlePostPayment, getUserSubscribedFeatures, notifyPaymentFailure } from "../../services/paypal.service";
import { Plan } from "../../models/v1/plan.model";
import { Feature } from "../../models/v1/feature.model";
import { User } from "../../models/v1/user.model";
import { SlackService } from "../../services/slack.service";
import {
  SlackChannel,
  SlackEventType,
  SlackNode,
  SlackProvider,
  SlackSeverity,
} from "../../utils/enum";
import { getEnvironmentFromHost } from "../../utils/slack-helpers";

const logger = getServiceLogger("paypal-controller");

/**
 * Create PayPal Order
 * @route POST /api/v1/paypal/create-order
 * @access Private (requires authentication)
 */
export const handleCreateOrder = catchAsyncError(
  async (req: Request, res: Response) => {
    const { currency, featureId } = req.body;
    const user = req.user;
    const host = req.headers.host || req.headers.origin || "localhost";

    if (!featureId) {
      throw new ErrorHandler("Feature ID is required", 400);
    }

    if (!user) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    // Verify feature exists and use its price as the authoritative amount
    const feature = await Feature.findByPk(featureId);
    if (!feature) {
      throw new ErrorHandler("Feature not found", 404);
    }

    const amount = Number(feature.price).toFixed(2);

    let orderId: string;
    let orderData: any;
    let plan: Plan;
    try {
      // Create PayPal order
      ({ orderId, orderData } = await createPayPalOrder(
        amount,
        currency || "AUD",
        featureId,
        user.id,
      ));

      // Create plan in database with awaiting_payment status
      plan = await Plan.create({
        userId: user.id,
        title: feature.title,
        featureId: feature.id,
        profileIds: [],
        hasExpired: false,
        validityPeriod: feature.validityPeriod,
        paypalOrderId: orderId,
        paymentStatus: "awaiting_payment",
        paymentAmount: parseFloat(amount),
        paymentCurrency: currency || "AUD",
      });
    } catch (error) {
      notifyPaymentFailure({
        stage: "Order Creation",
        error,
        host,
        user: {
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          id: user.id,
        },
      });
      throw error;
    }

    logger.info(`Plan created for user ${user.id} with order ${orderId}`);

    // Send Slack notification to paid-sub channel
    const location = getEnvironmentFromHost(host);

    setImmediate(async () => {
      try {
        await SlackService.notify({
          location,
          host,
          node: SlackNode.PAYMENT,
          provider: SlackProvider.PAYPAL,
          severity: SlackSeverity.INFO,
          trigger: `PayPal Order Created: ${orderId}`,
          type: SlackEventType.PAYMENT_ATTEMPT,
          channel: SlackChannel.PAID_SUB,
          teamMentions: "CSM",
          body: `PayPal order created successfully.
Order ID: ${orderId}
Plan Name: ${feature.title}
Amount: ${amount} ${currency || "AUD"}
Status: Awaiting Payment
User: ${user.firstName} ${user.lastName} (${user.email})
Next steps: Customer needs to complete payment.`,
        });
        logger.info(`✅ Slack notification sent for PayPal order: ${orderId}`);
      } catch (error: any) {
        logger.error(`❌ Failed to send Slack notification: ${error.message}`);
      }
    });

    res.status(200).json(
      ApiResponse.success({
        data: {
          orderId,
          plan,
          orderData,
        },
        message: "PayPal order created successfully",
      }),
    );
  },
);

/**
 * Get PayPal Order Details
 * @route GET /api/v1/paypal/order/:orderId
 * @access Private (requires authentication)
 */
export const handleGetOrderDetails = catchAsyncError(
  async (req: Request, res: Response) => {
    const { orderId } = req.params;
    const user = req.user;

    if (!orderId) {
      throw new ErrorHandler("Order ID is required", 400);
    }

    if (!user) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    // Get plan from database and verify ownership before hitting PayPal API
    const plan = await Plan.findOne({
      where: { paypalOrderId: orderId },
      include: [{ model: Feature, as: "feature" }],
    });

    if (!plan) {
      throw new ErrorHandler("Order not found", 404);
    }

    if (plan.userId !== user.id) {
      throw new ErrorHandler("Unauthorized: You do not have access to this order", 403);
    }

    const orderData = await getPayPalOrderDetails(orderId);

    logger.info(`Retrieved order details for: ${orderId}`);

    res.status(200).json(
      ApiResponse.success({
        data: {
          orderData,
          plan,
        },
        message: "Order details retrieved successfully",
      }),
    );
  },
);

/**
 * Capture PayPal Order
 * @route POST /api/v1/paypal/capture-order
 * @access Private (requires authentication)
 */
export const handleCaptureOrder = catchAsyncError(
  async (req: Request, res: Response) => {
    const { orderId } = req.body;
    const user = req.user;
    const host = req.headers.host || req.headers.origin || "localhost";

    if (!orderId) {
      throw new ErrorHandler("Order ID is required", 400);
    }

    if (!user) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    // Handle post-payment processing (capture, update plan, update user)
    let plan: Plan;
    let updatedUser: User;
    let feature: Feature;
    let captureData: any;
    try {
      ({ plan, user: updatedUser, feature, captureData } =
        await handlePostPayment(orderId, user.id, host));
    } catch (error) {
      notifyPaymentFailure({
        stage: "Payment Capture",
        error,
        orderId,
        host,
        user: {
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          id: user.id,
        },
      });
      throw error;
    }

    const location = getEnvironmentFromHost(host);

    if (plan.paymentStatus === "failed") {
      // Capture completed but PayPal declined/failed the payment — alert with a fix
      notifyPaymentFailure({
        stage: "Payment Capture (declined by PayPal)",
        error: new Error("PayPal capture failed/declined"),
        orderId,
        host,
        user: {
          firstName: updatedUser.firstName,
          lastName: updatedUser.lastName,
          email: updatedUser.email,
          id: updatedUser.id,
        },
      });
    } else {
      // Send Slack notification to paid-sub channel for payment confirmation
      setImmediate(async () => {
        try {
          await SlackService.notify({
            location,
            host,
            node: SlackNode.PAYMENT,
            provider: SlackProvider.PAYPAL,
            severity: SlackSeverity.INFO,
            trigger: `PayPal Payment Captured: ${orderId}`,
            type: SlackEventType.PAYMENT_SUCCESS,
            channel: SlackChannel.PAID_SUB,
            teamMentions: "CSM",
            body: `PayPal payment captured successfully.
Order ID: ${orderId}
Plan Name: ${feature.title}
Amount: ${plan.paymentAmount} ${plan.paymentCurrency}
Status: ${plan.paymentStatus}
User: ${updatedUser.firstName} ${updatedUser.lastName} (${updatedUser.email})
Next steps: CSM Team follow up the customer and assign PC to the customer.`,
          });
          logger.info(`✅ Slack notification sent for PayPal capture: ${orderId}`);
        } catch (error: any) {
          logger.error(`❌ Failed to send Slack notification: ${error.message}`);
        }
      });
    }

    const statusMessages: Record<string, string> = {
      completed: "Payment captured successfully",
      pending: "Payment is pending review by PayPal. Your subscription will activate once confirmed.",
      failed: "Payment capture failed. Please try again or use a different payment method.",
      awaiting_payment: "Payment capture did not complete. Please try again.",
    };

    const message = statusMessages[plan.paymentStatus] ?? "Payment capture status unknown";
    const httpStatus = plan.paymentStatus === "completed" ? 200 : plan.paymentStatus === "pending" ? 202 : 400;

    res.status(httpStatus).json(
      ApiResponse.success({
        data: {
          plan,
          user: updatedUser,
          captureData,
          paymentStatus: plan.paymentStatus,
        },
        message,
      }),
    );
  },
);

/**
 * Get User Subscribed Features
 * @route GET /api/v1/paypal/subscriptions
 * @access Private (requires authentication)
 */
export const handleGetUserSubscriptions = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;

    if (!user) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const { plans, totalSubscriptions, activeSubscriptions } =
      await getUserSubscribedFeatures(user.id);

    logger.info(
      `Retrieved ${plans.length} subscriptions for user ${user.id}`,
    );

    res.status(200).json(
      ApiResponse.success({
        data: {
          plans,
          totalSubscriptions,
          activeSubscriptions,
        },
        message: "User subscriptions retrieved successfully",
      }),
    );
  },
);
