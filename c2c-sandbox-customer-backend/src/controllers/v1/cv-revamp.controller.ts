import { Request, Response } from 'express';
import { getServiceLogger } from '../../utils/createLogger';
import CvRevampService from '../../services/cv-revamp.service';
import { CvStatus } from '../../models/v1/cv-revamp.model';

const logger = getServiceLogger('cv-revamp-controller');

/**
 * CV Revamp Controller
 * Optimized implementation: faster, stable, with proper error handling
 * All business logic delegated to service layer
 */
export const CvRevampController = {
  /**
   * Submit CV for revamp processing
   * Supports ?useDefault=true to automatically use user's default CV
   * @route POST
   */
  async submitCvRevamp(req: Request, res: Response) {
    try {
      const userId = req.user?.id;

      let useDefault = ""
      let cvId = ""


      let defaultDoc = await CvRevampService.getUserDefaultCV(userId);

      if (!defaultDoc) {
        defaultDoc = await CvRevampService.setDefaultCV(userId);
      }
      
      if (defaultDoc) {
        cvId = defaultDoc.id;
      }

      logger.info(`CVID value = ${cvId}`)

      // Validate cvId presence
      if (!cvId) {
        return res.status(400).json({
          success: false,
          message: 'No resume found. Please upload a CV before requesting a revamp.'
        });
      }

      // Submit to background service
      const result = await CvRevampService.submitToBackgroundService(cvId);

      if (result.success) {
        return res.status(200).json({
          success: true,
          message: 'Document submitted for revamp successfully',
          data: { cvId }
        });
      }

      const statusCode = result.status || (result.code === 'TIMEOUT' ? 504 : result.code === 'SERVICE_UNAVAILABLE' ? 503 : 400);
      
      return res.status(statusCode).json({
        success: false,
        message: result.message || 'Failed to submit CV for revamp',
        code: result.code,
        serviceResponse: result.serviceResponse
      });

    } catch (error: any) {
      console.error('[CV-REVAMP] Controller error:', error);
      
      return res.status(500).json({
        success: false,
        message: 'Internal server error processing CV revamp request',
        error: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  },

  /**
   * Get revamped CV documents list
   * @route GET /api/v1/cv-revamp
   */
  async getRevampedDocuments(req: Request, res: Response) {
    try {
      const userId = req.user?.id;
      const { create, cvId, docId } = req.query;

      // Handle create action
      if (create && cvId) {
        await CvRevampService.submitToBackgroundService(cvId as string);
        
        return res.status(200).json({
          success: true,
          message: 'Document submitted for revamp'
        });
      }

      // Query existing documents
      const docs = await CvRevampService.getUserRevampedDocuments(userId, { docId: docId as string });

      return res.status(200).json({
        success: true,
        data: docs
      });

    } catch (error) {
      console.error('[CV-REVAMP] Fetch error:', error);
      return res.status(500).json({
        success: false,
        message: 'Failed to fetch revamped documents'
      });
    }
  },

  /**
   * Update revamped document status
   * @route PATCH 
   */
  async updateDocumentStatus(req: Request, res: Response) {
    try {
      const { docId, action } = req.query;

      if (!docId) {
        return res.status(400).json({ success: false, message: 'docId is required' });
      }

      if (!action) {
        return res.status(400).json({ success: false, message: 'action is required' });
      }

      const status = action.toString().toLowerCase() as CvStatus;
      if (!Object.values(CvStatus).includes(status)) {
        return res.status(400).json({
          success: false,
          message: `Invalid action. Valid values: ${Object.values(CvStatus).join(', ')}`
        });
      }

      const result = await CvRevampService.updateDocumentStatus(docId as string, status);

      if (!result.success) {
        return res.status(404).json(result);
      }

      return res.status(200).json({
        success: true,
        message: 'Document updated successfully',
        data: result.data
      });

    } catch (error) {
      console.error('[CV-REVAMP] Update error:', error);
      return res.status(500).json({
        success: false,
        message: 'Failed to update document status'
      });
    }
  },

  /**
   * Delete revamped document
   * @route DELETE /api/v1/cv-revamp
   */
  async deleteDocument(req: Request, res: Response) {
    try {
      const { docId } = req.query;

      if (!docId) {
        return res.status(400).json({ success: false, message: 'docId is required' });
      }

      const result = await CvRevampService.deleteDocument(docId as string);

      if (!result.success) {
        return res.status(404).json(result);
      }

      return res.status(200).json(result);

    } catch (error) {
      console.error('[CV-REVAMP] Delete error:', error);
      return res.status(500).json({
        success: false,
        message: 'Failed to delete document'
      });
    }
  }
};

export default CvRevampController;