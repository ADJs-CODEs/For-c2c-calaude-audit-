import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import ApiResponse from "../../utils/apiResponse";
import {
  parseInterviewPrepForm,
  uploadInterviewPrepEvidence,
  getUserInterviewPrepEvidence,
  getEvidenceById,
  deleteInterviewPrepEvidence,
  deleteAllEvidence,
} from "../../services/interview-prep.service";

const logger = getServiceLogger("interview-prep-controller");

/**
 * Upload interview prep evidence files
 * @route POST /api/v1/interview-prep/evidence
 */
export const uploadInterviewPrepEvidenceHandler = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    logger.info(`[UploadEvidence] Start - User: ${userId}`);
    logger.info(`[UploadEvidence] Content-Type: ${req.headers["content-type"]}`);

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    // Parse the form
    const { fields, files } = await parseInterviewPrepForm(req);
    logger.info(
      `[UploadEvidence] Form parsed. Fields: ${Object.keys(fields)}, Files: ${Object.keys(files)}`
    );

    // Upload evidence using service
    const result = await uploadInterviewPrepEvidence(userId, fields, files);

    res.status(201).json(
      ApiResponse.success({
        message: "Evidence uploaded successfully",
        data: result,
      })
    );

    logger.info(
      `[UploadEvidence] Complete - User ${userId} uploaded ${result.items.length} evidence item(s)`
    );
  }
);

/**
 * Get interview prep evidence for a user
 * @route GET /api/v1/interview-prep/evidence
 */
export const getInterviewPrepEvidenceHandler = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { prepId, sessionId } = req.query;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const result = await getUserInterviewPrepEvidence(
      userId,
      prepId as string,
      sessionId as string
    );

    res.status(200).json(
      ApiResponse.success({
        data: result,
      })
    );

    logger.info(
      `[GetEvidence] Retrieved ${result.count} evidence items for user ${userId}`
    );
  }
);

/**
 * Get single evidence by ID
 * @route GET /api/v1/interview-prep/evidence/:id
 */
export const getEvidenceByIdHandler = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Evidence ID is required", 400);
    }

    const evidence = await getEvidenceById(userId, id);

    if (!evidence) {
      throw new ErrorHandler("Evidence not found", 404);
    }

    res.status(200).json(
      ApiResponse.success({
        data: { evidence },
      })
    );

    logger.info(`[GetEvidenceById] Retrieved evidence ${id} for user ${userId}`);
  }
);

/**
 * Delete interview prep evidence
 * @route DELETE /api/v1/interview-prep/evidence/:id
 */
export const deleteInterviewPrepEvidenceHandler = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Evidence ID is required", 400);
    }

    const result = await deleteInterviewPrepEvidence(userId, id);

    res.status(200).json(
      ApiResponse.success({
        message: "Evidence deleted successfully",
        data: result,
      })
    );

    logger.info(`[DeleteEvidence] User ${userId} deleted evidence: ${id}`);
  }
);

/**
 * Delete all evidence for a user (optionally filtered)
 * @route DELETE /api/v1/interview-prep/evidence
 */
export const deleteAllEvidenceHandler = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { prepId, sessionId } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const deletedCount = await deleteAllEvidence(userId, prepId, sessionId);

    res.status(200).json(
      ApiResponse.success({
        message: `${deletedCount} evidence item(s) deleted successfully`,
        data: { deletedCount },
      })
    );

    logger.info(`[DeleteAllEvidence] User ${userId} deleted ${deletedCount} evidence items`);
  }
);