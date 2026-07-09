import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { Request, Response } from "express";
import ApiResponse from "../utils/apiResponse";

const rateLimitHandler = (message: string) => (_req: Request, res: Response) => {
  res.status(429).json(ApiResponse.error({ message, statusCode: 429 }));
};

/**
 * Limits OTP send/resend and forgot-password requests.
 * Key: IP + email so a single address can't be bombed from one IP,
 * and a single IP can't spam many different addresses.
 * Allows 10 requests per hour.
 */
export const otpSendLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: (req: Request) => `${ipKeyGenerator(req.ip ?? "")}:${(req.body?.email ?? "").toLowerCase()}`,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: rateLimitHandler(
    "Too many OTP requests. Please wait 1 hour before requesting another code.",
  ),
});

/**
 * Limits registration attempts per IP.
 * Allows 5 registrations per hour — enough for legitimate use, blocks bulk account creation.
 */
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: rateLimitHandler(
    "Too many registration attempts from this IP. Please try again in an hour.",
  ),
});

/**
 * Limits OTP verification attempts per IP.
 * Allows 10 attempts per 1 hour to block brute-force guessing without
 * locking out a user who mistyped a few times.
 */
export const verifyOtpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: rateLimitHandler(
    "Too many verification attempts. Please wait 1 hour before trying again.",
  ),
});

// ========== AI SUPPORT RATE LIMITERS (following same pattern) ==========

/**
 * Limits creating new AI chat sessions.
 * Allows 10 sessions per hour per IP.
 */
export const aiSessionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: rateLimitHandler(
    "Too many chat sessions created. Please wait 1 hour before creating more sessions.",
  ),
});

/**
 * Limits sending AI messages.
 * Allows 30 messages per minute per IP.
 */
export const aiMessageLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: rateLimitHandler(
    "Too many messages sent. Please wait a moment before sending more messages.",
  ),
});

/**
 * Limits fetching and deleting chat operations.
 * Allows 60 requests per minute per IP.
 */
export const aiChatLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: rateLimitHandler(
    "Too many requests. Please wait a moment before trying again.",
  ),
});
