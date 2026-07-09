import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  getUserMessages,
  createMessage,
  updateMessage,
  deleteMessage,
  bulkUpdateMessages,
  deleteAllMessages,
  getMessageStats,
} from "../../controllers/v1/inbox.controller";

const inboxRouterV1 = Router();

// Public routes (authentication required for all inbox routes)
inboxRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// Get all messages for the authenticated user
inboxRouterV1.get("/", getUserMessages);

// Create a new message for the authenticated user
inboxRouterV1.post("/", createMessage);

// Update a specific message for the authenticated user
inboxRouterV1.put("/:id", updateMessage);

// Delete a specific message for the authenticated user
inboxRouterV1.delete("/:id", deleteMessage);

// Bulk update messages for the authenticated user
inboxRouterV1.patch("/", bulkUpdateMessages);

// Delete all messages for the authenticated user
inboxRouterV1.delete("/", deleteAllMessages);

// Get message statistics for the authenticated user
inboxRouterV1.get("/stats", getMessageStats);

export default inboxRouterV1;