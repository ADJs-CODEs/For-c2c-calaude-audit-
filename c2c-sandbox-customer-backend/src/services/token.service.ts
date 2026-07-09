import { Op } from "sequelize";
import OTPToken from "../models/v1/otpToken.model";
import { getServiceLogger } from "../utils/createLogger";
import jwt from "jsonwebtoken";
import { getConnectedRedis } from "../config/redis";
import BlacklistedToken from "../models/v1/blacklistedToken.model";

const logger = getServiceLogger("tokens-service");

export async function cleanupExpiredTokens() {
  try {
    const now = new Date();

    // Expired tokens
    const expiredCount = await OTPToken.destroy({
      where: { expiresAt: { [Op.lt]: now } },
    });

    // Revoked but not yet expired (or expired revoked ones not caught above)
    const revokedCount = await OTPToken.destroy({
      where: {
        revoked: true,
        // Optional: keep revoked tokens for 24h for audit
        // updatedAt: { [Op.lt]: new Date(now.getTime() - 24 * 60 * 60 * 1000) }
      },
    });

    const totalDeleted = expiredCount + revokedCount;

    if (totalDeleted > 0) {
      logger.info(
        `Token cleanup complete: ${expiredCount} expired, ${revokedCount} revoked (total: ${totalDeleted})`,
      );
    } else {
      logger.debug("No tokens required cleanup");
    }
  } catch (error: any) {
    logger.error(`Token cleanup failed: ${error.message}`);
  }
}

export const blacklistToken = async (name: string, token: string) => {
  const decoded = jwt.decode(token) as jwt.JwtPayload;
  const exp = decoded?.exp;

  if (!exp) return;

  const ttl = exp - Math.floor(Date.now() / 1000);
  if (ttl <= 0) return; // already expired

  const redisClient = await getConnectedRedis();
  const redisKey = `BLACKLIST:${name}:${token}`;

  await redisClient?.setex(redisKey, ttl, "true");

  // Save to DB safely (idempotent)
  await BlacklistedToken.findOrCreate({
    where: { token },
    defaults: {
      token,
      expiresAt: new Date(exp * 1000),
    },
  });

  logger.info(`Blacklisted ${name} with TTL of ${ttl} seconds`);
};
