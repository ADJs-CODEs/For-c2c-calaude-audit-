import { getServiceLogger } from "../utils/createLogger";

import { NextFunction, Request, Response } from "express";
import catchAsyncError from "../utils/catchAsyncError";
import ErrorHandler from "../utils/errorHandler";
import jwt from "jsonwebtoken";
import { SIGN_IN_ACCESS_SECRET_KEY } from "../config/env";
import { handleGetUserInfo } from "../services/user.service";
import { decryptObjectData } from "../utils/security";
import { JwtPayload } from "../types/token.types";

const logger = getServiceLogger("authentication");

export const isUserAuthenticated = catchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    const token = req.authToken;

    if (!token) {
      logger.warn(
        `🔒 Unauthorized request — no token provided: ${req.method} ${req.path}`,
      );
      return next(new ErrorHandler("You are not currently logged in", 401));
    }

    const decodeAccess = jwt.verify(
      token,
      SIGN_IN_ACCESS_SECRET_KEY as string,
    ) as JwtPayload;

    const decrypted = decryptObjectData(decodeAccess.data);

    if (!decrypted) {
      logger.warn(
        `🔒 Failed to decrypt access token for: ${req.method} ${req.path}`,
      );
      return next(new ErrorHandler("Error decrypting access token", 401));
    }

    const userData: { id: string; role: string } = decrypted;
    const userId = userData.id;

    logger.info(
      `🔐 Authenticating user: ${userId} (${userData.role}) → ${req.method} ${req.path}`,
    );

    const { user } = await handleGetUserInfo(userId);

    req.user = user;

    logger.info(`✅ Authenticated: ${user.email} (${user.role})`);

    return next();
  },
);
