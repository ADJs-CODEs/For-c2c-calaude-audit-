import { Router } from "express";
import {
  uploadInterviewPrepEvidenceHandler,
  getInterviewPrepEvidenceHandler,
  getEvidenceByIdHandler,
  deleteInterviewPrepEvidenceHandler,
  deleteAllEvidenceHandler,
} from "../../controllers/v1/interview-prep.controller";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";

const interviewPrepRouterV1 = Router();

// Apply authentication middleware to all routes
interviewPrepRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// Evidence routes
interviewPrepRouterV1
  .route("/evidence")
  .post(uploadInterviewPrepEvidenceHandler)
  .get(getInterviewPrepEvidenceHandler)
  .delete(deleteAllEvidenceHandler);

// Single evidence routes
interviewPrepRouterV1
  .route("/evidence/:id")
  .get(getEvidenceByIdHandler)
  .delete(deleteInterviewPrepEvidenceHandler);

export default interviewPrepRouterV1;