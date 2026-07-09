import { Router } from 'express';
import CvRevampController from '../../controllers/v1/cv-revamp.controller';
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";

const cvRevampRouter = Router();

cvRevampRouter.use(checkBlacklistedTokens, isUserAuthenticated);

/**
 * CV Revamp Routes
 * All routes require authentication
 */

// Submit CV for revamp (supports ?useDefault=true)
cvRevampRouter.post('/', CvRevampController.submitCvRevamp);

// Get user's revamped documents
cvRevampRouter.get('/', CvRevampController.getRevampedDocuments);

// Update document status (approve/decline)
cvRevampRouter.patch('/', CvRevampController.updateDocumentStatus);

// Delete revamped document
cvRevampRouter.delete('/', CvRevampController.deleteDocument);

export default cvRevampRouter;