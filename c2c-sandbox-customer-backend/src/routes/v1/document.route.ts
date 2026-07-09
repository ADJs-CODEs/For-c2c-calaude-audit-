import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  extractCvDataPoints,
  setDefaultCvAndExtractDataPoints,
  getExtractedCvDataPoints,
  getDefaultCvDataPoints,
  shortenWords,
} from "../../controllers/v1/document.controller";

const documentRouterV1 = Router();

// Public routes (authentication required for all document routes)
documentRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// Shorten words/keywords using AI
documentRouterV1.post("/shorten-words", shortenWords);

// Extract CV data points from an uploaded document
documentRouterV1.post("/extract-cv-data-points", extractCvDataPoints);

// Set CV as default and extract data points
documentRouterV1.put("/extract-cv-data-points", setDefaultCvAndExtractDataPoints);

// Get default CV data points for the user
documentRouterV1.get("/default/extracted-data", getDefaultCvDataPoints);

// Get extracted CV data points for a specific document
documentRouterV1.get("/:id/extracted-data", getExtractedCvDataPoints);

export default documentRouterV1;
