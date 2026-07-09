import { Router } from "express";
import { handlePayPalWebhook } from "../../controllers/v1/paypal-webhook.controller";

const paypalWebhookRouterV1 = Router();

// No auth middleware — this endpoint is called by PayPal's servers, not logged-in users.
// Authenticity is verified inside the handler via PayPal's signature verification API.
paypalWebhookRouterV1.post("/", handlePayPalWebhook);

export default paypalWebhookRouterV1;
