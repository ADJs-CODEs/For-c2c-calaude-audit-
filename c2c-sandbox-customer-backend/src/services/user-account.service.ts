import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { Request } from "express";

const logger = getServiceLogger("user-account-service");

/**
 * Interface for IP geolocation response from ip-api.com
 */
interface IpApiResponse {
  status: "success" | "fail";
  country: string;
  countryCode: string;
  region: string;
  regionName: string;
  city: string;
  zip: string;
  lat: number;
  lon: number;
  timezone: string;
  isp: string;
  org: string;
  as: string;
  query: string;
  message?: string;
}

/**
 * Extract the client IP address from the request
 * Handles proxies, load balancers, and direct connections
 */
export const getClientIp = (req: Request): string => {
  const forwardedFor = req.headers["x-forwarded-for"];

  if (typeof forwardedFor === "string") {
    return forwardedFor.split(",")[0].trim();
  }

  if (Array.isArray(forwardedFor)) {
    return forwardedFor[0].trim();
  }

  const remoteAddress = req.socket.remoteAddress;

  // Handle IPv6 loopback
  if (remoteAddress === "::1" || remoteAddress === "::ffff:127.0.0.1") {
    return "127.0.0.1";
  }

  // Handle IPv4-mapped IPv6 addresses
  if (remoteAddress?.startsWith("::ffff:")) {
    return remoteAddress.replace("::ffff:", "");
  }

  return remoteAddress || "127.0.0.1";
};

/**
 * Fetch geolocation data for a given IP address using ip-api.com
 * @param ip - The IP address to look up
 * @returns Geolocation data from ip-api.com
 */
export const fetchLocationByIp = async (
  ip: string,
): Promise<IpApiResponse> => {
  try {
    logger.info(`[FetchLocationByIp] Fetching location for IP: ${ip}`);

    const response = await fetch(`http://ip-api.com/json/${ip}`, {
      signal: AbortSignal.timeout(5000), // 5 second timeout
    });

    if (!response.ok) {
      throw new ErrorHandler(
        `ip-api.com returned status ${response.status}`,
        502,
      );
    }

    const data: IpApiResponse = await response.json();

    if (data.status === "fail") {
      logger.warn(
        `[FetchLocationByIp] Failed to get location for IP ${ip}: ${data.message}`,
      );
      throw new ErrorHandler(
        data.message || "Failed to get location data",
        500,
      );
    }

    logger.info(
      `[FetchLocationByIp] Successfully resolved IP ${ip} to ${data.city}, ${data.country}`,
    );

    return data;
  } catch (error: any) {
    if (error instanceof ErrorHandler) {
      throw error;
    }

    if (error.name === "AbortError") {
      logger.error(`[FetchLocationByIp] Request timed out for IP: ${ip}`);
      throw new ErrorHandler("Location lookup timed out", 504);
    }

    logger.error(
      `[FetchLocationByIp] Error fetching location for IP ${ip}: ${error.message}`,
    );
    throw new ErrorHandler("Failed to fetch location data", 502);
  }
};

/**
 * Get location data based on the request's client IP
 * @param req - Express request object
 * @returns Geolocation data
 */
export const handleGetLocationData = async (req: Request) => {
  const ip = getClientIp(req);

  logger.info(`[HandleGetLocationData] Resolved client IP: ${ip}`);

  // For local/test environments, provide a mock response gracefully
  if (ip === "127.0.0.1" || ip === "::1") {
    logger.info(
      `[HandleGetLocationData] Local IP detected, fetching public IP data`,
    );
    // Fetch using the public IP of the server instead
    const data = await fetchLocationByIp("");
    return { location: data, clientIp: ip };
  }

  const data = await fetchLocationByIp(ip);

  return { location: data, clientIp: ip };
};