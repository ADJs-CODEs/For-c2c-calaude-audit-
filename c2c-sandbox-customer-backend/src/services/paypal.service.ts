import { PAYPAL_BASE_URL, PAYPAL_CLIENT_ID, PAYPAL_SECRET_KEY, PAYPAL_WEBHOOK_ID, TEAM_EMAIL, PROD_FRONTEND_URL } from "../config/env";
import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { Plan } from "../models/v1/plan.model";
import { Feature } from "../models/v1/feature.model";
import { User } from "../models/v1/user.model";
import { Profile } from "../models/v1/profile.model";
import { Role, SlackChannel, SlackEventType, SlackNode, SlackProvider, SlackSeverity, RevenueStatus } from "../utils/enum";
import { Referrer } from "../models/v1/referrer.model";
import { SubscriptionTier } from "../models/v1/feature.model";
import { updateServiceHistory } from "../utils/user-helper";
import { handleCampaignManagement } from "./campaign.service";
import { sendMail } from "../config/sendGrid";
import { SlackService } from "./slack.service";
import { getFullName, getFrontendUrl } from "../utils/helpers";
import { getEnvironmentFromHost } from "../utils/slack-helpers";
import { generateAndUploadTermsPdf } from "../utils/pdfGenerator";
import { sendTermsConditionsEmail } from "./email.service";
import {
  generateZohoAccessToken,
  getAllZohoItems,
  verifyTokenAndRetrieveContact,
  createZohoInvoice,
  createZohoPayment,
} from "./zoho.service";
import { setCachedUser } from "./cache/user.cache.service";
import { UserProgressProcessor, progressValues } from "../utils/user-progress-processor";
import path from "path";

const logger = getServiceLogger("paypal-service");
const mailDirectory = path.resolve(__dirname, "../views/emails");

/**
 * Map a PayPal / Zoho payment failure to an actionable, human-readable fix
 * so the on-call team knows what to do the moment the alert lands in Slack.
 */
export const getRecommendedPaymentFix = (message = ""): string => {
  const m = message.toLowerCase();

  // --- PayPal ---
  if (m.includes("missing_paypal_api_credentials") || m.includes("authenticate with paypal"))
    return "PayPal credentials are missing/invalid. Verify PAYPAL_CLIENT_ID, PAYPAL_SECRET_KEY and PAYPAL_BASE_URL in the environment, and confirm they match the mode (sandbox vs live).";
  if (m.includes("signature"))
    return "Webhook signature verification failed. Verify PAYPAL_WEBHOOK_ID matches the webhook configured in the PayPal dashboard and that the app mode (sandbox/live) is correct — until fixed, ALL pending→completed/denied resolutions are silently dropped.";
  if (m.includes("already has an active subscription"))
    return "Expected guard — the user already has an active subscription, so a new charge was blocked. If the customer disputes this, verify `campaignActive` / `hasActiveSubscription` on their record.";
  if (m.includes("create paypal order"))
    return "PayPal rejected order creation. Check PayPal API status, the amount/currency values sent, and that the API credentials are valid for this environment.";
  if (m.includes("capture") && (m.includes("fail") || m.includes("declin")))
    return "PayPal could not capture the order — the buyer's funding instrument was likely declined. Check the order in the PayPal dashboard and ask the customer to retry or use another payment method.";
  if (m.includes("already been captured"))
    return "Idempotency guard — this order was already captured. No action needed; do NOT re-capture.";
  if (m.includes("already pending"))
    return "Order is pending review by PayPal (e.g. eCheck). No action needed — the webhook will finalise it once PayPal confirms.";
  if (m.includes("plan not found"))
    return "No plan matches this PayPal order ID. Verify the order-creation step persisted the Plan with the correct paypalOrderId.";
  if (m.includes("does not belong to user") || m.includes("unauthorized"))
    return "Order/user mismatch. Confirm the authenticated user owns this order — possible tampering or a stale session.";
  if (m.includes("user not found"))
    return "User record missing for this payment. Check data integrity between the Plan and User tables.";
  if (m.includes("feature not found"))
    return "The purchased Feature/Plan no longer exists. Restore or re-map the featureId referenced by this plan.";

  // --- Zoho Books (invoicing side-effect) ---
  if (m.includes("zoho item not found"))
    return "Create (or rename) an Item in Zoho Books whose name EXACTLY matches the plan title (case & spacing must match).";
  if (m.includes("authenticate with zoho") || m.includes("zoho access token"))
    return "Zoho auth failed. Regenerate ZOHO_REFRESH_TOKEN — it is likely expired or revoked.";
  if (m.includes("zoho"))
    return "Zoho Books rejected the request. Check the item/customer/tax configuration and the Zoho error logged alongside this alert.";

  return "Unhandled payment failure. Check the service logs for the full stack trace and the PayPal/Zoho API response.";
};

interface PaymentFailureContext {
  stage: string;
  error: unknown;
  orderId?: string;
  host?: string;
  user?: { firstName?: string; lastName?: string; email?: string; id?: string };
  severity?: SlackSeverity;
}

/**
 * Fire-and-forget Slack alert for ANY payment failure, annotated with a
 * recommended fix. Never throws — safe to call from inside catch blocks.
 */
export const notifyPaymentFailure = ({
  stage,
  error,
  orderId,
  host = "localhost",
  user,
  severity = SlackSeverity.ERROR,
}: PaymentFailureContext): void => {
  const message =
    error instanceof Error ? error.message : String(error ?? "Unknown error");
  const recommendedFix = getRecommendedPaymentFix(message);
  const location = getEnvironmentFromHost(host);

  setImmediate(async () => {
    try {
      await SlackService.notify({
        location,
        host,
        node: SlackNode.PAYMENT,
        provider: SlackProvider.PAYPAL,
        severity,
        type: SlackEventType.PAYMENT_FAILURE,
        channel: SlackChannel.CRY_WOLF,
        teamMentions: "CSM",
        trigger: `PayPal Failure — ${stage}${orderId ? `: ${orderId}` : ""}`,
        body: `❌ A PayPal payment failure occurred.
Stage: ${stage}
${orderId ? `Order ID: ${orderId}\n` : ""}${
          user
            ? `User: ${user.firstName ?? ""} ${user.lastName ?? ""} (${
                user.email ?? user.id ?? "unknown"
              })\n`
            : ""
        }Error: ${message}

🛠️ Recommended fix: ${recommendedFix}`,
      });
      logger.info(`Slack payment-failure alert sent for stage: ${stage}`);
    } catch (slackError) {
      logger.error(`Failed to send payment-failure Slack alert: ${slackError}`);
    }
  });
};

/**
 * Generate PayPal access token using client credentials
 * @returns Access token string
 */
export const generatePayPalAccessToken = async (): Promise<string> => {
  try {
    if (!PAYPAL_CLIENT_ID || !PAYPAL_SECRET_KEY) {
      throw new Error("MISSING_PAYPAL_API_CREDENTIALS");
    }

    const auth = Buffer.from(
      `${PAYPAL_CLIENT_ID}:${PAYPAL_SECRET_KEY}`,
    ).toString("base64");

    const response = await fetchWithTimeout(`${PAYPAL_BASE_URL}/v1/oauth2/token`, {
      method: "POST",
      body: "grant_type=client_credentials",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });

    if (!response.ok) {
      const errorData = await response.text();
      logger.error(`PayPal auth failed: ${errorData}`);
      throw new Error("Failed to generate PayPal access token");
    }

    const data = await response.json();
    logger.info("PayPal access token generated successfully");
    return data.access_token;
  } catch (error) {
    logger.error("Failed to generate PayPal Access Token:", error);
    throw new ErrorHandler("Failed to authenticate with PayPal", 500);
  }
};

/**
 * Create a PayPal order
 * @param amount - Order amount
 * @param currency - Currency code (default: AUD)
 * @param featureId - Feature ID being purchased
 * @returns Created order data with orderId
 */
export const createPayPalOrder = async (
  amount: string,
  currency: string = "AUD",
  featureId: string,
  userId: string,
): Promise<{ orderId: string; orderData: any }> => {
  try {
    const accessToken = await generatePayPalAccessToken();
    const url = `${PAYPAL_BASE_URL}/v2/checkout/orders`;

// Check if user has active subscription
    const user = await User.findByPk(userId);
    if (!user) {
      throw new ErrorHandler("User not found", 404);
    }

    if (user.campaignActive || user.hasActiveSubscription) {
      throw new ErrorHandler("User already has an active subscription. No need to pay again.", 403);
    }

    const orderData = {
      intent: "CAPTURE",
      purchase_units: [
        {
          amount: {
            currency_code: currency,
            value: amount,
          },
          description: `Feature purchase: ${featureId}`,
          custom_id: featureId,
        },
      ],
    };

    const response = await fetchWithTimeout(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(orderData),
    });

    if (!response.ok) {
      const errorData = await response.json();
      logger.error(`PayPal order creation failed: ${JSON.stringify(errorData)}`);
      throw new ErrorHandler(
        errorData.message || "Failed to create PayPal order",
        response.status,
      );
    }

    const data = await response.json();
    logger.info(`PayPal order created: ${data.id}`);

    return {
      orderId: data.id,
      orderData: data,
    };
  } catch (error) {
    if (error instanceof ErrorHandler) {
      throw error;
    }
    logger.error("Error creating PayPal order:", error);
    throw new ErrorHandler("Failed to create PayPal order", 500);
  }
};

/**
 * Get PayPal order details
 * @param orderId - PayPal order ID
 * @returns Order details
 */
export const getPayPalOrderDetails = async (orderId: string): Promise<any> => {
  try {
    if (!orderId) {
      throw new ErrorHandler("Order ID is required", 400);
    }

    const accessToken = await generatePayPalAccessToken();
    const url = `${PAYPAL_BASE_URL}/v2/checkout/orders/${orderId}`;

    const response = await fetchWithTimeout(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      const errorData = await response.json();
      logger.error(`PayPal get order failed: ${JSON.stringify(errorData)}`);
      throw new ErrorHandler(
        errorData.message || "Failed to get PayPal order details",
        response.status,
      );
    }

    const data = await response.json();
    logger.info(`PayPal order ${orderId} retrieved successfully`);
    return data;
  } catch (error) {
    if (error instanceof ErrorHandler) {
      throw error;
    }
    logger.error("Error getting PayPal order:", error);
    throw new ErrorHandler("Failed to get PayPal order details", 500);
  }
};

/**
 * Capture a PayPal order
 * @param orderId - PayPal order ID to capture
 * @returns Captured order data
 */
export const capturePayPalOrder = async (orderId: string): Promise<any> => {
  try {
    if (!orderId) {
      throw new ErrorHandler("Order ID is required", 400);
    }

    const accessToken = await generatePayPalAccessToken();
    const url = `${PAYPAL_BASE_URL}/v2/checkout/orders/${orderId}/capture`;

    const response = await fetchWithTimeout(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      const errorData = await response.json();
      logger.error(`PayPal capture failed: ${JSON.stringify(errorData)}`);
      throw new ErrorHandler(
        errorData.message || "Failed to capture PayPal order",
        response.status,
      );
    }

    const data = await response.json();
    logger.info(`PayPal order ${orderId} captured successfully`);
    return data;
  } catch (error) {
    if (error instanceof ErrorHandler) {
      throw error;
    }
    logger.error("Error capturing PayPal order:", error);
    throw new ErrorHandler("Failed to capture PayPal order", 500);
  }
};

/**
 * Get plan payload for creating a new plan
 * @param featureId - Feature/Plan ID
 * @param userId - User ID
 * @param profileId - Profile ID
 * @returns Plan payload object
 */
export const getPlanPayload = async (
  featureId: string,
  userId: string,
  profileId: string,
): Promise<{
  title: string;
  featureId: string;
  validityPeriod: string;
  profileIds: string[];
  userId: string;
}> => {
  // Retrieve the features of the selected Plan
  const feature = await Feature.findByPk(featureId);
  if (!feature) {
    throw new Error("Plan feature not found.");
  }

  // Info to update
  const payload = {
    title: feature.title,
    featureId: feature.id,
    validityPeriod: feature.validityPeriod,
    profileIds: [profileId],
    userId,
  };

  return payload;
};

/**
 * Update collections after payment - User, Plan, Profile
 * @param userPayload - User update payload
 * @param planPayload - Plan creation payload
 * @returns Created plan
 */
export const updateCollections = async (
  userPayload: { role: string },
  planPayload: {
    title: string;
    featureId: string;
    validityPeriod: string;
    profileIds: string[];
    userId: string;
  },
): Promise<Plan> => {
  const { userId } = planPayload;

  // Update User
  const updatedUser = await User.update(userPayload, {
    where: { id: userId },
    returning: true,
  });
  if (!updatedUser) {
    throw new Error("User not updated!");
  }

  // Create Plan
  const createdPlan = await Plan.create(planPayload);
  if (!createdPlan) {
    throw new Error("Plan not created!");
  }

  // Update Profile
  if (planPayload.profileIds.length > 0) {
    const updatedProfile = await Profile.update(
      { planId: createdPlan.id, isActive: true },
      { where: { id: planPayload.profileIds[0] } },
    );
    if (!updatedProfile) {
      throw new Error("Profile not updated!");
    }
  }

  logger.info(`Collections updated for user ${userId}`);

  return createdPlan;
};

/**
 * Handle Zoho invoice creation after successful payment
 * @param userId - User ID
 * @param feature - Feature being purchased
 * @param plan - Plan data
 * @param orderId - PayPal order ID
 * @returns Zoho invoice data
 */
export const handleZohoInvoiceCreation = async (
  userId: string,
  feature: Feature,
  plan: Plan,
  orderId: string,
  host: string = "localhost",
): Promise<any> => {
  // Only generate real Zoho Books invoices from the live production deployment.
  // getFrontendUrl() resolves to PROD_FRONTEND_URL (www.cvtocareer.com) only when
  // NODE_ENV=prod; every other environment (local, rat, iat, sit, uat) is a
  // testing platform where we must NOT create real Zoho records.
  const isProduction = getFrontendUrl() === PROD_FRONTEND_URL;
  if (!isProduction) {
    logger.info(
      `Skipping Zoho invoice creation — non-production environment. Zoho runs only when the active frontend URL is PROD_FRONTEND_URL (${PROD_FRONTEND_URL}).`,
    );

    setImmediate(async () => {
      try {
        await SlackService.notify({
          location: getEnvironmentFromHost(host),
          host,
          node: SlackNode.FINANCE,
          provider: SlackProvider.ZOHO_BOOKS,
          severity: SlackSeverity.INFO,
          type: SlackEventType.SYSTEM_NOTIFICATION,
          channel: SlackChannel.CRY_WOLF,
          trigger: `Zoho Invoice Skipped: ${orderId}`,
          body: `⏭️ Zoho invoice creation was skipped — non-production environment.
Order ID: ${orderId}
Plan: ${feature.title}
User ID: ${userId}
Active frontend URL is not PROD_FRONTEND_URL (${PROD_FRONTEND_URL}).
Immediate impact: No Zoho Books invoice/payment record was created. This is expected on testing platforms.`,
        });
      } catch (slackError) {
        logger.error(`Failed to send Zoho-skip Slack notification: ${slackError}`);
      }
    });

    return null;
  }

  try {
    // Generate Zoho access token
    const zohoToken = await generateZohoAccessToken();

    // Get items from Zoho Books and find matching item
    const items = await getAllZohoItems(zohoToken);
    const item = items.find((i: any) => i.name === feature.title);

    if (!item) {
      logger.warn(`Zoho item not found for plan: ${feature.title}`);
      notifyPaymentFailure({
        stage: "Zoho Invoice Creation — item not found",
        error: new Error(`Zoho item not found for plan title "${feature.title}"`),
        orderId,
        host,
        user: { id: userId },
      });
      return null;
    }

    // Get user details
    const user = await User.findByPk(userId);
    if (!user) {
      logger.warn(`User not found for Zoho invoice: ${userId}`);
      notifyPaymentFailure({
        stage: "Zoho Invoice Creation",
        error: new Error(`User not found for Zoho invoice: ${userId}`),
        orderId,
        host,
        user: { id: userId },
      });
      return null;
    }

    // Get or create contact in Zoho Books
    const contactData = await verifyTokenAndRetrieveContact(
      zohoToken,
      user.email,
      user.firstName,
      user.lastName || "",
      userId,
    );

    const contact = contactData[0];
    const contactPerson = contactData[1];

    // Create invoice payload
    const invoicePayload = {
      customer_id: contact.contact_id,
      contact_persons: [contactPerson.contact_person_id],
      line_items: [
        {
          item_id: item.item_id,
          quantity: 1,
          rate: (plan.paymentAmount || 0) / 1.1, // Exclude tax
        },
      ],
      payment_options: {
        payment_gateways: [
          {
            configured: true,
            additional_field1: "standard",
            gateway_name: "paypal",
          },
        ],
      },
      date: new Date().toISOString().split("T")[0],
    };

    // Create invoice in Zoho Books
    const invoiceResponse = await createZohoInvoice(invoicePayload, zohoToken);
    const zohoInvoice = invoiceResponse?.invoice;

    // Create payment record if payment was successful
    if (plan.paymentStatus === "completed" && zohoInvoice) {
      const paymentPayload = {
        customer_id: contact.contact_id,
        payment_mode: "paypal",
        amount: plan.paymentAmount || 0,
        date: new Date().toISOString().split("T")[0],
        reference_number: orderId,
        invoices: [
          {
            invoice_id: zohoInvoice.invoice_id,
            amount_applied: plan.paymentAmount || 0,
          },
        ],
      };

      await createZohoPayment(paymentPayload, zohoToken);
      logger.info(`Zoho payment created for invoice ${zohoInvoice.invoice_id}`);
    }

    logger.info(`Zoho invoice created: ${zohoInvoice?.invoice_id}`);
    return zohoInvoice;
  } catch (error) {
    logger.error("Zoho invoice creation error:", error);
    notifyPaymentFailure({
      stage: "Zoho Invoice Creation",
      error,
      orderId,
      host,
      user: { id: userId },
    });
    return null;
  }
};

/**
 * Run all side effects for a completed payment: user updates, Zoho, campaign, emails, T&C PDF.
 * Called from handlePostPayment (synchronous capture) and the PayPal webhook (pending→completed).
 */
export const runCompletedPaymentProcessing = async (
  plan: Plan,
  user: User,
  feature: Feature,
  orderId: string,
  host: string,
): Promise<void> => {
  const userId = user.id;

  await updateServiceHistory(userId, feature.title);
  await setCachedUser(userId, user);

  setImmediate(async () => {
    try {
      const progressProcessor = new UserProgressProcessor();
      await progressProcessor.updateUserProgress(userId, progressValues.PAYMENT_CONFIRMED);
      // Refresh cache with updated user after progress change
      const updatedUser = await User.findByPk(userId);
      if (updatedUser) {
        await setCachedUser(userId, updatedUser);
      }
      logger.info(`User progress updated to PAYMENT_CONFIRMED for user: ${userId}`);
    } catch (error) {
      logger.error(`Failed to update user progress: ${error}`);
    }
  });

  setImmediate(async () => {
    try {
      await user.update({
        role: Role.CLIENT,
        campaignActive: true,
        hasActiveSubscription: true,
        selectedPlan: feature.title,
        plan: feature.title,
        planId: plan.id,
        returnCount: (user.returnCount ?? 0) + 1,
      });
      logger.info(`User status updated for campaign and subscription: ${userId}`);

      if (feature.tier === SubscriptionTier.GOLD || feature.tier === SubscriptionTier.PLATINUM) {
        try {
          const secondaryProfile = await Profile.create({ userId, name: "secondary", isActive: true });
          logger.info(`Secondary profile created for Gold/Platinum plan: ${secondaryProfile.id}`);
          await plan.update({ profileIds: [...plan.profileIds, secondaryProfile.id] });
          logger.info(`Secondary profile added to plan: ${secondaryProfile.id}`);
        } catch (error) {
          logger.error(`Failed to create secondary profile: ${error}`);
        }
      }

      // Update referral status to PAID now that user has an active subscription
      const referralRecord = await Referrer.findOne({ where: { userId } });
      if (referralRecord) {
        await referralRecord.update({ referralStatus: RevenueStatus.PAID });
        logger.info(`Referral status updated to PAID for user: ${userId}`);
      }
    } catch (error) {
      logger.error(`Failed to update user status: ${error}`);
    }
  });

  setImmediate(async () => {
    try {
      await handleZohoInvoiceCreation(userId, feature, plan, orderId, host);
    } catch (error) {
      logger.error(`Zoho invoice creation failed: ${error}`);
    }
  });

  setImmediate(async () => {
    try {
      await handleCampaignManagement(
        host,
        {
          firstName: user.firstName,
          middleName: user.middleName,
          lastName: user.lastName || "",
          email: user.email,
          uniqueId: user.uniqueId || "",
          country: user.country,
          id: user.id,
        },
        feature.title,
        userId,
        getFrontendUrl(),
      );
    } catch (error) {
      logger.error(`Campaign management failed: ${error}`);
    }
  });

  setImmediate(async () => {
    try {
      const fullName = getFullName(user);
      const frontendUrl = getFrontendUrl();

      await Promise.all([
        sendMail({
          email: user.email,
          subject: `${feature.title} Service Activated Successfully`,
          templateName: "service-subscription-user.ejs",
          templateDir: mailDirectory,
          templateData: {
            name: user.firstName,
            plan: feature.title,
            frontendUrl,
            currentYear: new Date().getFullYear(),
          },
        }),
        sendMail({
          email: TEAM_EMAIL!,
          subject: `Payment Received from ${fullName}`,
          templateName: "service-subscription-admin.ejs",
          templateDir: mailDirectory,
          templateData: {
            name: fullName,
            email: user.email,
            plan: feature.title,
            link: `${frontendUrl}/admin-dashboard/users/${user.id}`,
            frontendUrl,
            currentYear: new Date().getFullYear(),
          },
        }),
      ]);

      logger.info(`Post-payment notifications sent for order ${orderId}`);
    } catch (error) {
      logger.error(`Post-payment notifications failed: ${error}`);
    }
  });

  setImmediate(async () => {
    try {
      const frontendUrl = getFrontendUrl();
      const clientName = getFullName(user);

      logger.info(`Generating Terms & Conditions PDF for user ${userId}`);
      const pdfResult = await generateAndUploadTermsPdf(clientName);
      logger.info(`Terms & Conditions PDF generated: ${pdfResult.fileUrl}`);

      const pdfResponse = await fetchWithTimeout(pdfResult.fileUrl, {}, 15000);
      const pdfBuffer = Buffer.from(await pdfResponse.arrayBuffer());
      const pdfBase64 = pdfBuffer.toString("base64");

      await sendTermsConditionsEmail({
        name: user.firstName,
        email: user.email,
        planName: feature.title,
        validityPeriod: feature.validityPeriod || "As per plan",
        frontendUrl,
        pdfAttachment: {
          filename: `Terms_and_Conditions_${clientName.replace(/\s/g, "_")}.pdf`,
          content: pdfBase64,
          type: "application/pdf",
        },
      });

      logger.info(`Terms & Conditions email sent to ${user.email} for order ${orderId}`);
    } catch (error) {
      logger.error(`Failed to send Terms & Conditions email: ${error}`);
    }
  });
};

/**
 * Handle post-payment processing
 * Updates plan status, user role, service history, Zoho invoices, and sends notifications
 * @param orderId - PayPal order ID
 * @param userId - User ID
 * @param host - Host for notifications
 * @returns Updated plan, user, and feature data
 */
export const handlePostPayment = async (
  orderId: string,
  userId: string,
  host: string = "localhost",
): Promise<{
  plan: Plan;
  user: User;
  feature: Feature;
  captureData: any;
}> => {

  if (!orderId) {
    throw new ErrorHandler("Order ID is required", 400);
  }

  // Find the plan with this PayPal order ID
  const plan = await Plan.findOne({
    where: { paypalOrderId: orderId },
    include: [{ model: Feature, as: "feature" }],
  });

  if (!plan) {
    throw new ErrorHandler("Plan not found for this order", 404);
  }

  // Verify the plan belongs to the user
  if (plan.userId !== userId) {
    throw new ErrorHandler("Unauthorized: Plan does not belong to user", 403);
  }

  // Idempotency guard — prevent double-capture and replay attacks
  if (plan.paymentStatus === "completed") {
    throw new ErrorHandler("This order has already been captured", 409);
  }
  if (plan.paymentStatus === "failed") {
    throw new ErrorHandler("This order has a failed payment status and cannot be captured", 400);
  }
  if (plan.paymentStatus === "pending") {
    throw new ErrorHandler("This order is already pending payment review by PayPal", 409);
  }

  // Capture the PayPal order
  const captureData = await capturePayPalOrder(orderId);

  // Extract payment details from capture response
  const purchaseUnit = captureData.purchase_units?.[0];
  const capture = purchaseUnit?.payments?.captures?.[0];
  const paymentStatus = capture?.status;

  // Determine plan status based on payment status
  // PayPal capture statuses: COMPLETED, DECLINED, FAILED, PENDING (eCheck, regulatory review, etc.)
  let planPaymentStatus: "awaiting_payment" | "completed" | "failed" | "pending" = "awaiting_payment";
  if (paymentStatus === "COMPLETED") {
    planPaymentStatus = "completed";
  } else if (paymentStatus === "FAILED" || paymentStatus === "DECLINED") {
    planPaymentStatus = "failed";
  } else if (paymentStatus === "PENDING") {
    planPaymentStatus = "pending";
  }

  // Update the plan with capture data
  await plan.update({
    paymentStatus: planPaymentStatus,
    paypalCaptureData: captureData,
  });

  // Get user and update role to client
  const user = await User.findByPk(userId);
  if (!user) {
    throw new ErrorHandler("User not found", 404);
  }

  // Get the feature
  const feature = await Feature.findByPk(plan.featureId);
  if (!feature) {
    throw new ErrorHandler("Feature not found", 404);
  }

  // Get user profile
  const userProfile = await Profile.findOne({ where: { userId } });
  if (!userProfile) {
    throw new ErrorHandler("User profile not found", 404);
  }

  // Process successful payment
  if (planPaymentStatus === "completed") {
    await runCompletedPaymentProcessing(plan, user, feature, orderId, host);
  }

  logger.info(`Post-payment processing completed for order ${orderId}`);

  return {
    plan,
    user,
    feature,
    captureData,
  };
};

/**
 * Verify a PayPal webhook event signature using PayPal's verification API.
 * Returns true only when PayPal confirms the event is genuine.
 */
export const verifyPayPalWebhookSignature = async (
  headers: Record<string, string>,
  rawBody: string,
): Promise<boolean> => {
  try {
    if (!PAYPAL_WEBHOOK_ID) {
      logger.error("PAYPAL_WEBHOOK_ID is not set — cannot verify webhook");
      return false;
    }

    const accessToken = await generatePayPalAccessToken();

    const response = await fetchWithTimeout(
      `${PAYPAL_BASE_URL}/v1/notifications/verify-webhook-signature`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          auth_algo: headers["paypal-auth-algo"],
          cert_url: headers["paypal-cert-url"],
          transmission_id: headers["paypal-transmission-id"],
          transmission_sig: headers["paypal-transmission-sig"],
          transmission_time: headers["paypal-transmission-time"],
          webhook_id: PAYPAL_WEBHOOK_ID,
          webhook_event: JSON.parse(rawBody),
        }),
      },
    );

    if (!response.ok) {
      logger.error(`PayPal webhook verification request failed: ${response.status}`);
      return false;
    }

    const data = await response.json();
    return data.verification_status === "SUCCESS";
  } catch (error) {
    logger.error("PayPal webhook signature verification threw:", error);
    return false;
  }
};

/**
 * Get all features a user has subscribed for
 * @param userId - User ID
 * @returns Array of plans with their associated features
 */
export const getUserSubscribedFeatures = async (
  userId: string,
): Promise<{
  plans: Plan[];
  totalSubscriptions: number;
  activeSubscriptions: number;
}> => {
  try {
    // Find all plans for the user with completed payment status
    const plans = await Plan.findAll({
      where: { userId },
      include: [
        {
          model: Feature,
          as: "feature",
          required: false,
        },
      ],
      order: [["createdAt", "DESC"]],
    });

    // Count active subscriptions (not expired and payment completed)
    const now = new Date();
    const activeSubscriptions = plans.filter(
      (plan) => plan.paymentStatus === "completed" && !plan.hasExpired,
    ).length;

    logger.info(
      `Retrieved ${plans.length} subscribed features for user ${userId}`,
    );

    return {
      plans,
      totalSubscriptions: plans.length,
      activeSubscriptions,
    };
  } catch (error) {
    logger.error("Error getting user subscribed features:", error);
    throw new ErrorHandler("Failed to get user subscribed features", 500);
  }
};
