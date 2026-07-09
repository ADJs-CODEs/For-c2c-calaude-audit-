import { Router } from "express";
import { CvWorthController } from "../../controllers/v1/cv-worth.controller";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";

const cvWorthRouterV1 = Router();

// Public routes (authentication required for all CV worth routes)
cvWorthRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// Calculate CV market worth
cvWorthRouterV1.get("/", CvWorthController.calculateCvWorth);
// Get all resumes/CVs for the authenticated user
cvWorthRouterV1.get("/resumes", CvWorthController.getUserResumes);

export default cvWorthRouterV1;
