import axios from 'axios';
import { Op } from 'sequelize';
import { CvRevamp, CvStatus } from '../models/v1/cv-revamp.model';
import { Upload } from '../models/v1/upload.model';
import * as env from '../config/env';
import { getServiceLogger } from "../utils/createLogger";

const logger = getServiceLogger("cv-revamp-service");

/**
 * CV Revamp Service Layer
 * Handles all business logic for CV revamp operations
 * Optimized for performance, stability and error handling
 */
export class CvRevampService {
  private static axiosInstance = axios.create({
    timeout: 30000,
    headers: { 'Content-Type': 'application/json' },
    maxRedirects: 0,
    validateStatus: (status) => status >= 200 && status < 300
  });

  /**
   * Get user's default CV document
   */
  static async getUserDefaultCV(userId: string) {
    logger.info(`[GetUserDefaultCV] Fetching default CV for user ${userId}`);
    return await Upload.findOne({
      where: {
        userId,
        type: 'resume',
        isDefault: true,
        isDeleted: false
      },
      attributes: ['id'],
      raw: true
    });
  }

  /**
   * Get a resume and set it as default
   */
  static async setDefaultCV(userId: string) {
    logger.info(`[SetDefaultCV] Setting default CV for user ${userId}`);
    const resume = await Upload.findOne({
      where: {
        userId,
        type: 'resume',
        isDeleted: false
      },
      attributes: ['id'],
      order: [['createdAt', 'DESC']], // ✅ Get the most recent one
      raw: true
    });

    if (!resume) {
      logger.warn(`[SetDefaultCV] No resume found for user ${userId}`);
      return null; // ✅ Return null instead of throwing, let controller handle it
    }

    // Now set this resume as default asynchronously
    logger.info(`[SetDefaultCV] Setting CV ${resume.id} as default for user ${userId}`);
    setImmediate(async () => {
      try {
        await Upload.update(
          { isDefault: true },
          { where: { id: resume.id, userId, type: 'resume', isDeleted: false } }
        );
      } catch (error) {
        logger.error("[SetDefaultCV] Failed to set default CV: ", error);
      }
    });

    return resume;
  }


  /**
   * Submit CV to background processing service
   */
  static async submitToBackgroundService(cvId: string) {
    try {

      logger.info(`[SubmitToBackgroundService] Submitting CV ${cvId} to background service at ${env.BACKGROUND_SERVICE_URL}`);
      const response = await this.axiosInstance.post(
        `${env.BACKGROUND_SERVICE_URL}/api/cv-production/add`,
        { cvId }
      );

      logger.info(`[SubmitToBackgroundService] response - ${response}`)
      return {
        success: true,
        status: response.status,
        data: response.data
      };

    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        if (error.code === 'ECONNABORTED') {
          return { success: false, code: 'TIMEOUT', message: 'Background service timeout' };
        }
        if (error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND') {
          return { success: false, code: 'SERVICE_UNAVAILABLE', message: 'Background service unavailable' };
        }
        return {
          success: false,
          code: error.code,
          status: error.response?.status,
          message: error.message,
          serviceResponse: error.response?.data
        };
      }

      return { success: false, code: 'UNKNOWN_ERROR', message: error.message };
    }
  }

  /**
   * Get all revamped documents for user
   */
  static async getUserRevampedDocuments(userId: string, filters: { docId?: string } = {}) {

    logger.info(`[GetUserRevampedDocuments] Fetching revamped documents for user ${userId} with filters: ${JSON.stringify(filters)}`);
    const query: any = { userId };

    if (filters.docId) {
      query.sourceFile = filters.docId;
    }

    return await CvRevamp.findAll({
      where: query,
      include: [
        {
          model: Upload,
          as: 'sourceDocument',
          attributes: ['id', 'fileName', 'url', 'type']
        }
      ],
      order: [['createdAt', 'DESC']],
      raw: false
    });
  }

  /**
   * Update revamped document status
   */
  static async updateDocumentStatus(docId: string, status: CvStatus) {

    logger.info(`[UpdateDocumentStatus] Updating status of document ${docId} to ${status}`);
    const document = await CvRevamp.findByPk(docId);
    
    if (!document) {
      return { success: false, message: 'Document not found' };
    }

    document.status = status;
    await document.save();

    return { success: true, data: document };
  }

  /**
   * Delete revamped document
   */
  static async deleteDocument(docId: string) {

    logger.info(`[DeleteDocument] Deleting document ${docId}`);
    const document = await CvRevamp.findByPk(docId);
    
    if (!document) {
      return { success: false, message: 'Document not found' };
    }

    await document.destroy();
    return { success: true, message: 'Document deleted successfully' };
  }
}

export default CvRevampService;