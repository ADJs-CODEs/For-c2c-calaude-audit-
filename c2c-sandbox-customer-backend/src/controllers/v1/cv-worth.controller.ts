import { Request, Response } from "express";
import { CvWorthService, } from "../../services/cv-worth.service";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";

const logger = getServiceLogger("cv-worth-controller");

/**
 * CV Worth Controller - Handles CV market worth calculation endpoints
 */
export class CvWorthController {
  /**
   * Calculate CV market worth for the authenticated user
   */
  static async calculateCvWorth(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id;
      
      if (!userId) {
        res.status(401).json({
          success: false,
          message: "Unauthorized - User not authenticated"
        });
        return;
      }

      logger.info(`[CalculateCvWorth] Request from user ${userId}`);

      const result = await CvWorthService.calculateCvWorth(userId);

      res.status(200).json({
        success: true,
        data: result
      });

    } catch (error) {
      logger.error(`[CalculateCvWorth] Error: ${error}`);
      
      if (error instanceof ErrorHandler) {
        res.status(error.statusCode).json({
          success: false,
          message: error.message
        });
      } else {
        res.status(500).json({
          success: false,
          message: "Internal server error"
        });
      }
    }
  }

  /**
   * Get all resumes/CVs for the authenticated user
   */
  static async getUserResumes(req: Request, res: Response): Promise<void> {
    try {

      const userId = req.user?.id;
      
      if (!userId) {
        res.status(401).json({
          success: false,
          message: "Unauthorized - User not authenticated"
        });
        return;
      }

      logger.info(`[GetUserResumes] Request from user ${userId}`);

      const resumes = await CvWorthService.getUserResumes(userId);

      res.status(200).json({
        success: true,
        data: resumes
      });

    } catch (error) {
      logger.error(`[GetUserResumes] Error: ${error}`);
      
      if (error instanceof ErrorHandler) {
        res.status(error.statusCode).json({
          success: false,
          message: error.message
        });
      } else {
        res.status(500).json({
          success: false,
          message: "Internal server error"
        });
      }
    }
  }
}