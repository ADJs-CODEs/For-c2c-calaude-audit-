import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import ApiResponse from "../../utils/apiResponse";
import { DocumentService } from "../../services/document.service";

const logger = getServiceLogger("document-controller");

/**
 * Extract CV data points from an uploaded document
 * @route POST /api/v1/documents/extract-cv-data-points
 */
export const extractCvDataPoints = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    // Use service to extract CV data points
    const result = await DocumentService.extractCvDataPoints(userId, { id });

    res.status(200).json(ApiResponse.success({
      message: "CV data points extracted successfully",
      data: { upload: result.upload, cvDataPoints: result.cvDataPoints },
    }));
    logger.info(`[ExtractCvDataPoints] User ${userId} extracted data points from upload ${id}`);
  }
);

/**
 * Set CV as default and extract data points
 * @route PUT /api/v1/documents/extract-cv-data-points
 */
export const setDefaultCvAndExtractDataPoints = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id, cvType } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    // Use service to set default CV and extract data points
    const result = await DocumentService.setDefaultCvAndExtractDataPoints(userId, { id, cvType });

    res.status(200).json(ApiResponse.success({
      message: "CV set as default and data points extracted successfully",
      data: { upload: result.upload, cvDataPoints: result.cvDataPoints },
    }));
    logger.info(`[SetDefaultCvAndExtractDataPoints] User ${userId} set upload ${id} as default with cvType ${cvType}`);
  }
);

/**
 * Get extracted CV data points for a specific document
 * @route GET /api/v1/documents/:id/extracted-data
 */
export const getExtractedCvDataPoints = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    // Use service to get extracted CV data points
    const cvDataPoints = await DocumentService.getExtractedCvDataPoints(userId, id);

    res.status(200).json(ApiResponse.success({
      message: "Extracted CV data points retrieved successfully",
      data: { cvDataPoints },
    }));
    logger.info(`[GetExtractedCvDataPoints] User ${userId} retrieved extracted data points from upload ${id}`);
  }
);

/**
 * Get default CV data points for the user
 * @route GET /api/v1/documents/default/extracted-data
 */
export const getDefaultCvDataPoints = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    // Use service to get default CV data points
    const cvDataPoints = await DocumentService.getDefaultCvDataPoints(userId);

    if (!cvDataPoints) {
      res.status(200).json(ApiResponse.success({
        message: "No default CV found",
        data: { cvDataPoints: null },
      }));
      logger.info(`[GetDefaultCvDataPoints] No default CV found for user ${userId}`);
      return;
    }

    res.status(200).json(ApiResponse.success({
      message: "Default CV data points retrieved successfully",
      data: { cvDataPoints },
    }));
    logger.info(`[GetDefaultCvDataPoints] User ${userId} retrieved default CV data points`);
  }
);

/**
 * Shorten words/keywords using AI
 * @route POST /api/v1/documents/shorten-words
 */
export const shortenWords = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const host = req.get("host") || "localhost";
    const { words } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!words || !Array.isArray(words) || words.length === 0) {
      throw new ErrorHandler("Words array is required and must not be empty", 400);
    }

    // Use service to shorten words
    const result = await DocumentService.shortenWords(userId, words, req.user!, host);

    res.status(200).json(result);
    logger.info(`[ShortenWords] User ${userId} processed ${words.length} words`);
  }
);
