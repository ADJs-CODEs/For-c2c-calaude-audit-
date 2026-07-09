import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ApiResponse from "../../utils/apiResponse";
import { handleGetLocationData } from "../../services/user-account.service";

const logger = getServiceLogger("user-account-controller");

/**
 * Get location data based on the client's IP address
 * @route GET /api/v1/user-account/location
 */
export const getLocationData = catchAsyncError(
  async (req: Request, res: Response) => {
    logger.info(`[GetLocationData] Request received from IP lookup`);

    const { location, clientIp } = await handleGetLocationData(req);

    res.status(200).json(
      ApiResponse.success({
        message: "Location data retrieved successfully",
        data: {
          ip: clientIp,
          country: location.country,
          countryCode: location.countryCode,
          region: location.region,
          regionName: location.regionName,
          city: location.city,
          zip: location.zip,
          lat: location.lat,
          lon: location.lon,
          timezone: location.timezone,
          isp: location.isp,
          org: location.org,
          as: location.as,
        },
      }),
    );

    logger.info(
      `[GetLocationData] Successfully resolved location for IP ${clientIp}: ${location.city}, ${location.country}`,
    );
  },
);