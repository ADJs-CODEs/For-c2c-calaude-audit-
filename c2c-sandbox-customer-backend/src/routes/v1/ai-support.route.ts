// routes/v1/ai-support.routes.ts
import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  createSession,
  getChatMessages,
  sendMessage,
  deleteChat,
} from "../../controllers/v1/ai-support.controller";
import {
  aiSessionLimiter,
  aiMessageLimiter,
  aiChatLimiter,
} from "../../middlewares/rateLimiter";

const aiSupportRouterV1 = Router();

// Public routes (authentication required for all AI support routes)
aiSupportRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// Create a new chat session
aiSupportRouterV1.post("/session", aiSessionLimiter, createSession);

// Get chat messages by session ID
aiSupportRouterV1.get("/", aiChatLimiter, getChatMessages);

// Send a message and get AI response
aiSupportRouterV1.post("/", aiMessageLimiter, sendMessage);

// Delete a chat session
aiSupportRouterV1.delete("/", aiChatLimiter, deleteChat);

export default aiSupportRouterV1;
