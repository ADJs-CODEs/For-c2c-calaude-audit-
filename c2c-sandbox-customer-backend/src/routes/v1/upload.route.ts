import { Router } from "express";
import { isUserAuthenticated } from "../../middlewares/auth";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import {
  createUploads,
  getUserUploads,
  getUploadById,
  updateUpload,
  updateUploadStatus,
  deleteUpload,
  deleteMultipleUploads,
  getDeletedUploads,
  getDeletedUploadById,
  restoreUpload,
  permanentDeleteUpload,
  emptyRecycleBin,
  getUploadStatus,
  countUploadsByType,
  bulkUpdateStatus,
  getAllUploads,
  setDefaultCV,
  getDefaultCV,
  getSignedUrl,
  updateDocumentTitles,
  generateDocumentContent,
  updateProfileContent,
  generateKeywords,
  updateKeywords,
  updateTitles,
} from "../../controllers/v1/upload.controller";

const uploadRouterV1 = Router();

// Public routes (authentication required for all upload routes)
uploadRouterV1.use(checkBlacklistedTokens, isUserAuthenticated);

// Upload documents
uploadRouterV1.post("/", createUploads);

// Get all uploads for authenticated user
uploadRouterV1.get("/", getUserUploads);

// Get upload status
uploadRouterV1.get("/status", getUploadStatus);

// Count uploads by type
uploadRouterV1.get("/count", countUploadsByType);

// Get all uploads with pagination (Admin access)
uploadRouterV1.get("/all", getAllUploads);

// Get a signed URL for downloading a document (MUST be before /:id route)
uploadRouterV1.get("/getSignedUrl", getSignedUrl);

// Get the default CV/Resume for the authenticated user (MUST be before /:id route)
uploadRouterV1.get("/default", getDefaultCV);

// Delete multiple uploads
uploadRouterV1.delete("/bulk", deleteMultipleUploads);

// Bulk update upload status
uploadRouterV1.patch("/bulk/status", bulkUpdateStatus);

// Get deleted uploads (recycle bin)
uploadRouterV1.get("/trash", getDeletedUploads);

// Empty recycle bin
uploadRouterV1.delete("/trash", emptyRecycleBin);

// Get deleted upload by ID
uploadRouterV1.get("/trash/:id", getDeletedUploadById);

// Permanently delete a document
uploadRouterV1.delete("/trash/:id", permanentDeleteUpload);

// Restore a deleted upload
uploadRouterV1.post("/trash/:id/restore", restoreUpload);

// Rename documents (filename update)
uploadRouterV1.post("/rename-documents", updateDocumentTitles);

// Generate Keywords & Role Titles from CV (Unified optimized endpoint)
uploadRouterV1.post("/generate-content", generateDocumentContent);

// Update Profile Keywords / Role Titles (Approve / Decline)
uploadRouterV1.post("/update-profile", updateProfileContent);

// Exact same endpoints as c2c-customer-v2
uploadRouterV1.post("/generate-keywords", generateKeywords);
uploadRouterV1.post("/update-keywords", updateKeywords);
uploadRouterV1.post("/update-titles", updateTitles);

// Get upload by ID (MUST be after specific routes)
uploadRouterV1.get("/:id", getUploadById);

// Update an upload
uploadRouterV1.put("/:id", updateUpload);

// Delete an upload
uploadRouterV1.delete("/:id", deleteUpload);

// Update upload status
uploadRouterV1.patch("/:id/status", updateUploadStatus);

// Set a specific CV/Resume as the default
uploadRouterV1.patch("/:id/set-default", setDefaultCV); 

export default uploadRouterV1;
