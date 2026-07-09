import { getServiceLogger } from "../utils/createLogger";
import { NextFunction, Request, Response } from "express";
import ErrorHandler from "../utils/errorHandler";

const logger = getServiceLogger("central-app-error");

const centralAppErrors = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  logger.error(err.message);

  // 🔥 ADD THIS CHECK FIRST - Handle Rate Limit errors
  // Check for express-rate-limit error (statusCode 429)
  if (err.statusCode === 429 || err.message?.includes("Too many requests")) {
    return res.status(429).json({
      success: false,
      message:
        "Too many requests from this IP, please try again after 1 minute",
      statusCode: 429,
    });
  }

  err.statusCode = typeof err === "object" ? err.statusCode || 500 : 500;
  err.message =
    typeof err === "object"
      ? err.message || "Something went wrong. Please try again later."
      : String(err);
  err.name =
    typeof err === "object"
      ? err.name || "Something went wrong. Please try again later."
      : String(err);

  if (err.name === "TokenExpiredError" || err.message === "jwt expired") {
    const message = "Session ID has expired";
    err = new ErrorHandler(message, 400);
  }

  if (err.message === "jwt must be provided") {
    const message = "Session has no valid ID.";
    err = new ErrorHandler(message, 401);
  }

  if (err.message === "invalid signature") {
    const message = "Session is not authorized.";
    err = new ErrorHandler(message, 400);
  }

  if (err.name === "JsonWebTokenError") {
    const message = "Session can not be validated.";
    err = new ErrorHandler(message, 401);
  }

  if (err.name === "SequelizeHostNotFoundError") {
    const message = "Network error. Please check you network and reconnect";
    err = new ErrorHandler(message, 500);
  }

  if (err.message.startsWith("ConnectionManager.getConnection")) {
    const message = "Request could not be completed.";
    err = new ErrorHandler(message, 400);
  }

  if (err.message === "function max(uuid) does not exist") {
    const message =
      "System error: Unable to generate user ID. Please try again.";
    err = new ErrorHandler(message, 500);
  }

  res.apiError(err);
};

export default centralAppErrors;
