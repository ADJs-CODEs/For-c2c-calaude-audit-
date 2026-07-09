import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ApiResponse from "../../utils/apiResponse";
import { Location } from "../../models/v1/location.model";

const logger = getServiceLogger("location-controller");

/**
 * Get all locations
 * @route GET /api/v1/locations
 * @access Public
 */
export const handleGetAllLocations = catchAsyncError(
  async (req: Request, res: Response) => {
    const locations = await Location.findAll({
      order: [["currencyCode", "ASC"]],
    });

    logger.info(`Retrieved ${locations.length} locations`);

    res.status(200).json(
      ApiResponse.success({
        data: locations,
        message: "Locations retrieved successfully",
      })
    );
  }
);
