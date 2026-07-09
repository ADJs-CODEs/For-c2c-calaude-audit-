import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import {
  verifyPayPalWebhookSignature,
  runCompletedPaymentProcessing,
  notifyPaymentFailure,
} from "../../services/paypal.service";
import { Plan } from "../../models/v1/plan.model";
import { User } from "../../models/v1/user.model";
import { Feature } from "../../models/v1/feature.model";
import { SlackService } from "../../services/slack.service";
import {
  SlackChannel,
  SlackEventType,
  SlackNode,
  SlackProvider,
  SlackSeverity,
} from "../../utils/enum";
import { getEnvironmentFromHost } from "../../utils/slack-helpers";

const logger = getServiceLogger("paypal-webhook-controller");

/**
 * Handle PayPal webhook events.
 * Listens for PAYMENT.CAPTURE.COMPLETED and PAYMENT.CAPTURE.DENIED to resolve
 * payments that were left in a PENDING state after the initial capture attempt.
 *
 * @route POST /api/v1/paypal/webhook
 * @access Public (no auth — called by PayPal servers)
 */
export const handlePayPalWebhook = catchAsyncError(
  async (req: any, res: Response) => {
    // Always respond 200 immediately — PayPal retries on non-2xx responses
    const rawBody: string | undefined = req.rawBody;

    if (!rawBody) {
      logger.error("PayPal webhook: missing raw body");
      return res.status(200).json({ received: true });
    }

    const verified = await verifyPayPalWebhookSignature(
      req.headers as Record<string, string>,
      rawBody,
    );

    if (!verified) {
      logger.warn("PayPal webhook: signature verification failed — ignoring event");
      notifyPaymentFailure({
        stage: "Webhook — signature verification failed",
        error: new Error("PayPal webhook signature verification failed"),
        host: req.headers.host || "paypal-webhook",
        severity: SlackSeverity.CRITICAL,
      });
      return res.status(200).json({ received: true });
    }

    const eventType: string = req.body.event_type;
    const resource = req.body.resource;

    // Extract the PayPal order ID from the capture resource
    const orderId: string | undefined =
      resource?.supplementary_data?.related_ids?.order_id;

    logger.info(`PayPal webhook received: ${eventType}, order: ${orderId ?? "unknown"}`);

    if (!orderId) {
      logger.warn(`PayPal webhook: no order_id found in event ${eventType}`);
      return res.status(200).json({ received: true });
    }

    const plan = await Plan.findOne({ where: { paypalOrderId: orderId } });

    if (!plan) {
      logger.warn(`PayPal webhook: no plan found for order ${orderId}`);
      return res.status(200).json({ received: true });
    }

    // Idempotency guard — skip if already in a terminal state
    if (plan.paymentStatus === "completed" || plan.paymentStatus === "failed") {
      logger.info(
        `PayPal webhook: plan ${plan.id} already in terminal state "${plan.paymentStatus}" — skipping`,
      );
      return res.status(200).json({ received: true });
    }

    const host = req.headers.host || "paypal-webhook";
    const location = getEnvironmentFromHost(host);

    if (eventType === "PAYMENT.CAPTURE.COMPLETED") {
      await plan.update({ paymentStatus: "completed", paypalCaptureData: resource });

      const [user, feature] = await Promise.all([
        User.findByPk(plan.userId),
        Feature.findByPk(plan.featureId),
      ]);

      if (!user || !feature) {
        logger.error(
          `PayPal webhook: user or feature not found for plan ${plan.id} — status set to completed but side effects skipped`,
        );
        notifyPaymentFailure({
          stage: "Webhook — record missing after capture completed",
          error: new Error(
            `${!user ? "User not found" : "Feature not found"} for plan ${plan.id} (order ${orderId})`,
          ),
          orderId,
          host,
          user: user
            ? { firstName: user.firstName, lastName: user.lastName, email: user.email, id: user.id }
            : { id: plan.userId },
          severity: SlackSeverity.CRITICAL,
        });
        return res.status(200).json({ received: true });
      }

      await runCompletedPaymentProcessing(plan, user, feature, orderId, host);
      logger.info(`PayPal webhook: completed processing for order ${orderId}`);

      setImmediate(async () => {
        try {
          await SlackService.notify({
            location,
            host,
            node: SlackNode.PAYMENT,
            provider: SlackProvider.PAYPAL,
            severity: SlackSeverity.INFO,
            trigger: `PayPal Pending Payment Resolved: ${orderId}`,
            type: SlackEventType.PAYMENT_SUCCESS,
            channel: SlackChannel.PAID_SUB,
            teamMentions: "CSM",
            body: `Previously-pending PayPal payment has completed.
Order ID: ${orderId}
Plan: ${feature.title}
Amount: ${plan.paymentAmount} ${plan.paymentCurrency}
User: ${user.firstName} ${user.lastName} (${user.email})
Next steps: CSM Team follow up and assign PC to the customer.`,
          });
        } catch (error) {
          logger.error(`Failed to send Slack notification for resolved payment: ${error}`);
        }
      });
    } else if (eventType === "PAYMENT.CAPTURE.DENIED") {
      await plan.update({ paymentStatus: "failed", paypalCaptureData: resource });
      logger.info(`PayPal webhook: payment denied for order ${orderId}`);

      notifyPaymentFailure({
        stage: "Webhook — Payment Denied",
        error: new Error(
          `Previously-pending PayPal payment was denied — funding declined (plan ${plan.title}, user ${plan.userId})`,
        ),
        orderId,
        host,
      });
    }

    return res.status(200).json({ received: true });
  },
);
