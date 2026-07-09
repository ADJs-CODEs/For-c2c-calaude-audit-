import { Router } from "express";
import {
  createCustomerSupportSession,
  sendCustomerSupportMessage,
  getCustomerSessionMessages,
  submitCustomerFeedback,
  endCustomerSupportSession,
  getCustomerSessions
} from "../../controllers/v1/customer-support.controller";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";

const customerSupportRouterV1 = Router();

// All support routes require customer authentication
customerSupportRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

customerSupportRouterV1.post("/", createCustomerSupportSession);
customerSupportRouterV1.post("/:sessionId/messages", sendCustomerSupportMessage);
customerSupportRouterV1.get("/:sessionId/messages", getCustomerSessionMessages);
customerSupportRouterV1.post("/:sessionId/feedback", submitCustomerFeedback);
customerSupportRouterV1.put("/:sessionId/end", endCustomerSupportSession);
customerSupportRouterV1.get("/", getCustomerSessions);

export default customerSupportRouterV1;