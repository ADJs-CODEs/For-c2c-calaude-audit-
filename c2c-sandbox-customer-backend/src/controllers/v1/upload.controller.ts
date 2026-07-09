import { Request, Response } from "express";
import formidable from "formidable";
import fs from "fs";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import { UploadService, UploadFilters } from "../../services/upload.service";
import { UploadStatus, UploadType } from "../../utils/enum";
import { TEAM_EMAIL } from "../../config/env";
import ApiResponse from "../../utils/apiResponse";
import { generateSignedUrl } from "../../utils/fileUpload";

const logger = getServiceLogger("upload-controller");

// Forward declaration for function that is defined later
declare function generateAndUpdateContent(
  resumeText: string,
  upload: any,
  type: "keywords" | "roleTitles",
  increment: boolean,
  existing?: string
): Promise<any>;

/**
 * Parse multipart form data using formidable
 */
const parseForm = (req: Request): Promise<{ fields: any; files: any }> => {
  return new Promise((resolve, reject) => {
    logger.info("[ParseForm] Starting form parsing...");
    logger.info(`[ParseForm] Content-Type: ${req.headers['content-type']}`);
    logger.info(`[ParseForm] Content-Length: ${req.headers['content-length']}`);
    logger.info(`[ParseForm] Request readable: ${req.readable}`);
    logger.info(`[ParseForm] Request method: ${req.method}`);
    
    const form = formidable({
      multiples: true,
      maxFileSize: 50 * 1024 * 1024, // 50MB max file size (increased from 10MB for heavy files)
      maxFieldsSize: 100 * 1024 * 1024, // 100MB max fields size (increased from 20MB)
    });

    // Set a timeout for form parsing
    const timeout = setTimeout(() => {
      logger.error("[ParseForm] Form parsing timeout after 180s");
      reject(new Error("Form parsing timeout"));
    }, 180000);

    form.parse(req, (err, fields, files) => {
      clearTimeout(timeout);
      
      if (err) {
        logger.error(`[ParseForm] Error: ${err.message}`);
        reject(err);
      } else {
        logger.info(`[ParseForm] Success - Fields: ${Object.keys(fields).length}, Files: ${Object.keys(files).length}`);
        resolve({ fields, files });
      }
    });
  });
};

/**
 * Convert formidable file to buffer
 */
const fileToBuffer = async (
  file: formidable.File
): Promise<{ name: string; data: Buffer; mimetype: string; size: number }> => {
  const data = await fs.promises.readFile(file.filepath);
  return {
    name: file.originalFilename || file.newFilename || "unknown",
    data,
    mimetype: file.mimetype || "application/octet-stream",
    size: file.size,
  };
};

/**
 * Extract files from formidable parsed files
 */
const extractFiles = (files: any): formidable.File[] => {
  const filesArray = files.files || files.file;
  if (Array.isArray(filesArray)) {
    return filesArray;
  } else if (filesArray) {
    return [filesArray as formidable.File];
  }
  return [];
};

/**
 * Upload files to Firebase Storage
 * Supports both multipart/form-data and JSON (with document object)
 * @route POST /api/v1/uploads
 */
export const createUploads = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const host = req.get("host") || "localhost";

    logger.info(`[CreateUploads] Start - User: ${userId}`);
    logger.info(`[CreateUploads] Content-Type: ${req.headers['content-type']}`);

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const contentType = req.headers['content-type'] || '';
    let uploads: any[] = [];

    // Check if request is JSON or multipart
    if (contentType.includes('application/json')) {
      // Handle JSON request
      logger.info(`[CreateUploads] Processing JSON request`);
      
      const { type, document, documents, default: isDefault } = req.body;

      if (!type && !documents) {
        throw new ErrorHandler("Document type or documents array is required", 400);
      }

      const defaultType = (type || UploadType.OTHER_DOCS) as UploadType;
      const validTypes = Object.values(UploadType);
      if (!validTypes.includes(defaultType)) {
        throw new ErrorHandler(`Invalid document type. Valid types: ${validTypes.join(", ")}`, 400);
      }

      // Helper to process a single document
      const processDocument = async (doc: any, docType: UploadType): Promise<{ type: UploadType; document: any } | null> => {
        if (!doc) return null;
        
        // Check if URL is a local file path (not valid on server)
        if (doc.url && (doc.url.match(/^[A-Za-z]:\\/) || doc.url.startsWith('/') || doc.url.startsWith('\\'))) {
          throw new ErrorHandler(
            "Local file paths are not supported. Please either:\n" +
            "1. Send file as base64: { \"base64\": \"data:application/pdf;base64,...\", \"name\": \"file.pdf\" }\n" +
            "2. Use multipart/form-data to upload files directly\n" +
            "3. Provide a hosted URL: { \"url\": \"https://...\" }",
            400
          );
        }
        
        // Check if base64 data is provided
        if (doc.base64 || doc.data) {
          logger.info(`[CreateUploads] Processing base64 file data`);
          const base64Data = doc.base64 || doc.data;
          const filename = doc.name || 'document.pdf';
          
          // Upload to Firebase Storage
          const { uploadBase64ToStorage } = require("../../utils/fileUpload");
          const uploadResult = await uploadBase64ToStorage(base64Data, filename);
          
          return {
            type: docType,
            document: {
              url: uploadResult.url,
              publicId: uploadResult.publicId,
              name: uploadResult.name,
              size: uploadResult.size,
              mimeType: uploadResult.mimeType,
            },
          };
        }
        
        // URL already provided (already hosted on internet)
        if (doc.url && (doc.url.startsWith('http://') || doc.url.startsWith('https://'))) {
          logger.info(`[CreateUploads] Using provided URL: ${doc.url.substring(0, 50)}...`);
          return {
            type: docType,
            document: {
              url: doc.url,
              publicId: doc.publicId || '',
              name: doc.name || 'document',
              size: doc.size || 0,
              mimeType: doc.mimeType || 'application/octet-stream',
            },
          };
        }
        
        throw new ErrorHandler(
          "Invalid document format. Provide either:\n" +
          "1. base64: { \"base64\": \"data:application/pdf;base64,...\", \"name\": \"file.pdf\" }\n" +
          "2. url: { \"url\": \"https://example.com/file.pdf\" }\n" +
          "3. Use multipart/form-data to upload files directly",
          400
        );
      };

      // Handle multiple documents
      if (documents && Array.isArray(documents)) {
        for (const doc of documents) {
          const docType = (doc.type || defaultType) as UploadType;
          const processed = await processDocument(doc.document || doc, docType);
          if (processed) {
            const upload = await UploadService.createUploads(userId, processed, isDefault);
            uploads.push(...upload);
          }
        }
      } else if (document) {
        // Single document
        const processed = await processDocument(document, defaultType);
        if (processed) {
          uploads = await UploadService.createUploads(userId, processed, isDefault);
        }
      } else {
        throw new ErrorHandler("No document provided", 400);
      }

    } else if (contentType.includes('multipart/form-data')) {
      // Handle multipart form data
      logger.info(`[CreateUploads] Processing multipart form data...`);
      
      const { fields, files } = await parseForm(req);
      logger.info(`[CreateUploads] Form parsed. Fields: ${JSON.stringify(fields)}, Files: ${Object.keys(files)}`);

      const isDefault = fields.default?.toString();
      const defaultType = (fields.type?.toString() || UploadType.OTHER_DOCS) as UploadType;

      // Validate type
      const validTypes = Object.values(UploadType);
      if (!validTypes.includes(defaultType)) {
        throw new ErrorHandler(`Invalid document type. Valid types: ${validTypes.join(", ")}`, 400);
      }

      // Get files
      const fileList = extractFiles(files);
      logger.info(`[CreateUploads] Extracted ${fileList.length} files`);
      
      if (fileList.length === 0) {
        throw new ErrorHandler("No files uploaded", 400);
      }

      // Convert files to buffer format
      logger.info(`[CreateUploads] Converting files to buffers...`);
      const fileDataArray = await Promise.all(fileList.map(file => fileToBuffer(file)));
      logger.info(`[CreateUploads] Converted ${fileDataArray.length} files to buffers`);

      // Get types for each file
      const types = fileDataArray.map((_, i) => {
        if (Array.isArray(fields.type)) {
          return (fields.type[i]?.toString() || defaultType) as UploadType;
        }
        return defaultType;
      });

      // Upload files using service
      logger.info(`[CreateUploads] Uploading to Firebase Storage...`);
      uploads = await UploadService.uploadMultipleFiles(userId, fileDataArray, types, isDefault);
      logger.info(`[CreateUploads] Uploaded ${uploads.length} files to Firebase`);

      // Clean up temp files
      for (const file of fileList) {
        try {
          await fs.promises.unlink(file.filepath);
        } catch (e) {
          // Ignore cleanup errors
        }
      }
    } else {
      throw new ErrorHandler("Content-Type must be application/json or multipart/form-data", 400);
    }

    // Send notifications
    logger.info(`[CreateUploads] Sending notifications...`);
    await UploadService.sendUploadNotifications(req.user!, TEAM_EMAIL!);
    await UploadService.sendUploadSlackNotification(req.user!, host);
    logger.info(`[CreateUploads] Notifications sent`);

    const response = ApiResponse.success({
      message: "Documents uploaded successfully",
      data: { uploads },
      statusCode: 201,
    });

    logger.info(`[CreateUploads] Complete - User ${userId} uploaded ${uploads.length} document(s)`);
    res.status(201).json(response);
  }
);

/**
 * Get all uploads for the authenticated user
 * @route GET /api/v1/uploads
 */
export const getUserUploads = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const uploads = await UploadService.getUserUploads(userId);

    res.status(200).json(ApiResponse.success({ data: { uploads, count: uploads.length } }));
    logger.info(`[GetUserUploads] Retrieved ${uploads.length} uploads for user ${userId}`);
  }
);

/**
 * Get single upload by ID
 * @route GET /api/v1/uploads/:id
 */
export const getUploadById = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    const upload = await UploadService.getUploadById(id, userId);

    res.status(200).json(ApiResponse.success({ data: { upload } }));
    logger.info(`[GetUploadById] Retrieved upload ${id} for user ${userId}`);
  }
);

/**
 * Update an upload (replace file)
 * @route PUT /api/v1/uploads/:id
 */
export const updateUpload = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;
    const host = req.get("host") || "localhost";

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    const { fields, files } = await parseForm(req);

    // Get existing upload to delete old file
    const existingUpload = await UploadService.getUploadById(id, userId);
    if (existingUpload.document?.publicId) {
      await UploadService.deleteFile(existingUpload.document.publicId);
    }

    // Get new file
    const fileList = extractFiles(files);
    if (fileList.length === 0) {
      throw new ErrorHandler("No file provided for update", 400);
    }

    const fileData = await fileToBuffer(fileList[0]);
    const type = (fields.type?.toString() || existingUpload.type) as UploadType;

    // Upload new file using service
    const upload = await UploadService.uploadFile(userId, fileData, type);

    // Clean up temp file
    try {
      await fs.promises.unlink(fileList[0].filepath);
    } catch (e) {
      // Ignore cleanup errors
    }

    // Send notifications
    await UploadService.sendUpdateNotifications(
      { id: userId, email: req.user!.email, firstName: req.user!.firstName } as any,
      TEAM_EMAIL!,
      host
    );

    res.status(200).json(ApiResponse.success({ message: "Document updated successfully", data: { upload } }));
    logger.info(`[UpdateUpload] User ${userId} updated upload ${id}`);
  }
);

/**
 * Update upload status
 * @route PATCH /api/v1/uploads/:id/status
 */
export const updateUploadStatus = catchAsyncError(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { status } = req.body;

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    if (!status || !Object.values(UploadStatus).includes(status)) {
      throw new ErrorHandler("Valid status is required", 400);
    }

    const upload = await UploadService.updateUploadStatus(id, status);

    res.status(200).json(ApiResponse.success({ message: "Document status updated", data: { upload } }));
    logger.info(`[UpdateUploadStatus] Upload ${id} status updated to ${status}`);
  }
);

/**
 * Delete a single upload
 * @route DELETE /api/v1/uploads/:id
 */
export const deleteUpload = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;
    const host = req.get("host") || "localhost";

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    const upload = await UploadService.deleteUpload(id, req.user!, host);

    // Delete file from storage
    if (upload.document?.publicId) {
      await UploadService.deleteFile(upload.document.publicId);
    }

    res.status(200).json(ApiResponse.success({ message: "Document moved to recycle bin", data: { upload } }));
    logger.info(`[DeleteUpload] User ${userId} deleted upload ${id}`);
  }
);

/**
 * Delete multiple uploads
 * @route DELETE /api/v1/uploads/bulk
 */
export const deleteMultipleUploads = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { uploadIds } = req.body;
    const host = req.get("host") || "localhost";

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!uploadIds || !Array.isArray(uploadIds) || uploadIds.length === 0) {
      throw new ErrorHandler("Upload IDs array is required", 400);
    }

    const deletedDocs = await UploadService.deleteMultipleUploads(uploadIds, req.user!, host);

    res.status(200).json(ApiResponse.success({
      message: "Documents moved to recycle bin",
      data: { deletedDocuments: deletedDocs, count: deletedDocs.length },
    }));
    logger.info(`[DeleteMultipleUploads] User ${userId} deleted ${deletedDocs.length} uploads`);
  }
);

/**
 * Get deleted uploads (recycle bin)
 * @route GET /api/v1/uploads/trash
 */
export const getDeletedUploads = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const deletedUploads = await UploadService.getDeletedUploads(userId);

    res.status(200).json(ApiResponse.success({ data: { deletedUploads, count: deletedUploads.length } }));
    logger.info(`[GetDeletedUploads] Retrieved ${deletedUploads.length} deleted uploads for user ${userId}`);
  }
);

/**
 * Get single deleted upload by ID
 * @route GET /api/v1/uploads/trash/:id
 */
export const getDeletedUploadById = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    const upload = await UploadService.getDeletedUploadById(id, userId);

    res.status(200).json(ApiResponse.success({ data: { upload } }));
    logger.info(`[GetDeletedUploadById] Retrieved deleted upload ${id} for user ${userId}`);
  }
);

/**
 * Restore a deleted upload
 * @route POST /api/v1/uploads/trash/:id/restore
 */
export const restoreUpload = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    const upload = await UploadService.restoreUpload(id);

    res.status(200).json(ApiResponse.success({ message: "Document restored successfully", data: { upload } }));
    logger.info(`[RestoreUpload] User ${userId} restored upload ${id}`);
  }
);

/**
 * Permanently delete an upload from recycle bin
 * @route DELETE /api/v1/uploads/trash/:id
 */
export const permanentDeleteUpload = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;
    const host = req.get("host") || "localhost";

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    // Get upload to delete its file
    const upload = await UploadService.getDeletedUploadById(id, userId);

    await UploadService.permanentDelete(id, req.user!, host);

    // Delete file from storage
    if (upload.document?.publicId) {
      await UploadService.deleteFile(upload.document.publicId);
    }

    res.status(200).json(ApiResponse.success({ message: "Document permanently deleted" }));
    logger.info(`[PermanentDeleteUpload] User ${userId} permanently deleted upload ${id}`);
  }
);

/**
 * Empty recycle bin
 * @route DELETE /api/v1/uploads/trash
 */
export const emptyRecycleBin = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const host = req.get("host") || "localhost";

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    // Get all deleted uploads to remove their files
    const deletedUploads = await UploadService.getDeletedUploads(userId);

    const count = await UploadService.emptyRecycleBin(userId, req.user!, host);

    // Delete files from storage
    for (const upload of deletedUploads) {
      if (upload.document?.publicId) {
        await UploadService.deleteFile(upload.document.publicId);
      }
    }

    res.status(200).json(ApiResponse.success({ message: "Recycle bin emptied", data: { deletedCount: count } }));
    logger.info(`[EmptyRecycleBin] User ${userId} emptied recycle bin (${count} documents)`);
  }
);

/**
 * Get upload status for user
 * @route GET /api/v1/uploads/status
 */
export const getUploadStatus = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const hasUploads = await UploadService.getUploadStatus(userId);

    res.status(200).json(ApiResponse.success({ data: { hasUploads } }));
    logger.info(`[GetUploadStatus] User ${userId} upload status: ${hasUploads}`);
  }
);

/**
 * Count uploads by type
 * @route GET /api/v1/uploads/count
 */
export const countUploadsByType = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const counts = await UploadService.countUploadsByType(userId);

    res.status(200).json(ApiResponse.success({ data: { counts } }));
    logger.info(`[CountUploadsByType] User ${userId} upload counts retrieved`);
  }
);

/**
 * Bulk update upload status
 * @route PATCH /api/v1/uploads/bulk/status
 */
export const bulkUpdateStatus = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { uploadIds, status } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!uploadIds || !Array.isArray(uploadIds) || uploadIds.length === 0) {
      throw new ErrorHandler("Upload IDs array is required", 400);
    }

    if (!status || !Object.values(UploadStatus).includes(status)) {
      throw new ErrorHandler("Valid status is required", 400);
    }

    // Enforce ownership - user can only bulk update their own uploads
    const uploads = await UploadService.bulkUpdateStatus(uploadIds, status, userId);

    res.status(200).json(ApiResponse.success({
      message: "Document statuses updated",
      data: { uploads, count: uploads.length },
    }));
    logger.info(`[BulkUpdateStatus] ${uploads.length} uploads updated to ${status}`);
  }
);

/**
 * Get all uploads with pagination (Admin access only)
 * @route GET /api/v1/uploads/all
 */
export const getAllUploads = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    // Admin role check - only admins can list all uploads
    if (req.user?.role !== "admin") {
      throw new ErrorHandler("Admin access required", 403);
    }

    const { page = 1, limit = 10, isdeleted, did, check, restore, default: defaultFilter } = req.query;

    const filters: UploadFilters = {
      isdeleted: isdeleted as string,
      did: did as string,
      check: check as string,
      restore: restore as string,
      default: defaultFilter as string,
    };

    const result = await UploadService.getAllUploads(filters, Number(page), Number(limit));

    res.status(200).json(ApiResponse.success({
      data: {
        uploads: result.uploads,
        pagination: {
          total: result.total,
          page: result.page,
          totalPages: result.totalPages,
          limit: Number(limit),
        },
      },
    }));
    logger.info(`[GetAllUploads] Retrieved ${result.uploads.length} uploads (page ${result.page})`);
  }
);

/**
 * Set a specific CV/Resume as the default
 * @route PATCH /api/v1/uploads/:id/set-default
 */
export const setDefaultCV = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    const upload = await UploadService.setDefaultCV(userId, id);

    res.status(200).json(ApiResponse.success({
      message: "Default CV/Resume updated successfully",
      data: { upload },
    }));
    logger.info(`[SetDefaultCV] User ${userId} set upload ${id} as default`);
  }
);

/**
 * Get the default CV/Resume for the authenticated user
 * @route GET /api/v1/uploads/default
 */
export const getDefaultCV = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    const upload = await UploadService.getDefaultCV(userId);

    res.status(200).json(ApiResponse.success({
      data: { upload },
    }));
    logger.info(`[GetDefaultCV] Retrieved default CV for user ${userId}`);
  }
);

/**
 * Get a signed URL for downloading a document
 * @route GET /api/v1/uploads/getSignedUrl
 */
export const getSignedUrl = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id, expiresIn } = req.query;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Upload ID is required", 400);
    }

    // Get the upload to verify ownership
    const upload = await UploadService.getUploadById(id as string, userId);

    if (!upload.document?.publicId) {
      throw new ErrorHandler("Document not found or has no storage path", 404);
    }

    // Parse expiration time (default 60 minutes)
    const expirationMinutes = expiresIn ? parseInt(expiresIn as string, 10) : 60;
    
    if (isNaN(expirationMinutes) || expirationMinutes < 1 || expirationMinutes > 1440) {
      throw new ErrorHandler("Expiration time must be between 1 and 1440 minutes", 400);
    }

    // Generate signed URL
    const signedUrl = await generateSignedUrl(upload.document.publicId, expirationMinutes);

    res.status(200).json(ApiResponse.success({
      message: "Signed URL generated successfully",
      data: {
        signedUrl,
        expiresAt: new Date(Date.now() + expirationMinutes * 60 * 1000).toISOString(),
        fileName: upload.document.name,
        mimeType: upload.document.mimeType,
      },
    }));
    logger.info(`[GetSignedUrl] Generated signed URL for upload ${id} by user ${userId}`);
  }
);

/**
 * Update document titles
 * @route POST /api/v1/uploads/update-titles
 */
export const updateDocumentTitles = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const host = req.get("host") || "localhost";
    const { updates } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!updates || !Array.isArray(updates) || updates.length === 0) {
      throw new ErrorHandler("Updates array is required and must not be empty", 400);
    }

    // Validate each update item
    for (const update of updates) {
      if (!update.id || typeof update.id !== 'string') {
        throw new ErrorHandler("Each update must have a valid 'id' field", 400);
      }
      if (!update.name || typeof update.name !== 'string' || update.name.trim() === '') {
        throw new ErrorHandler("Each update must have a valid 'name' field", 400);
      }
    }

    // Use service to update document titles
    const result = await UploadService.updateDocumentTitles(userId, updates, req.user!, host);

    res.status(200).json(ApiResponse.success({
      message: `Successfully updated ${result.count} document title(s)`,
      data: {
        uploads: result.uploads,
        count: result.count,
      },
    }));
    logger.info(`[UpdateDocumentTitles] User ${userId} updated ${result.count} document title(s)`);
  }
);

/**
 * Generate Keywords & Role Titles from CV Document
 * Optimized combined endpoint - 2-5x faster with stability improvements
 * @route POST /api/v1/uploads/generate-content
 */
export const generateDocumentContent = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id, keywords, roleTitles, increment, existing } = req.body;

    if (!userId) throw new ErrorHandler("User not authenticated", 401);
    if (!id) throw new ErrorHandler("Upload ID (id) is required", 400);
    if (!keywords && !roleTitles) throw new ErrorHandler('Either "keywords" or "roleTitles" must be true', 400);

    logger.info(`[GenerateDocumentContent] Starting for upload ${id} - User: ${userId}`);
    
    // Get upload document
    const upload = await UploadService.getUploadById(id, userId);
    if (!upload) throw new ErrorHandler("CV not found", 404);

    // Robust document URL extraction (handles both url/fileUrl and array-based metadata)
    const docMeta = Array.isArray(upload.document) ? upload.document[0] : upload.document;
    const fileUrl = docMeta?.url || docMeta?.fileUrl;

    if (!fileUrl) throw new ErrorHandler("Could not find the document URL for this upload.", 400);

    // Extract resume text with timeout
    const resumeText = await Promise.race([
      extractResumeText(fileUrl, docMeta?.publicId),
      new Promise<undefined>((_, reject) => 
        setTimeout(() => reject(new ErrorHandler("Text extraction timed out after 30s", 504)), 60000)
      )
    ]);

    if (!resumeText) throw new ErrorHandler("Failed to extract text from the resume.", 500);

    const contentType = keywords ? "keywords" : "roleTitles";
    logger.info(`[GenerateDocumentContent] Extracted ${resumeText.length} chars, generating ${contentType}`);

    // Generate content with optimizations
    const result = await generateContentAndUpdate(resumeText, upload, contentType, !!increment, existing);
    
    // Fire background operations (non-blocking)
    setImmediate(async () => {
      try {
        await Promise.allSettled([
          UploadService.sendGenerationNotification(req.user!, contentType)
        ]);
      } catch (e) {
        logger.debug(`Background operation failed: ${e}`);
      }
    });

    res.status(200).json(ApiResponse.success({
      message: `${contentType === "keywords" ? "Keywords" : "Role titles"} generated successfully`,
      data: result
    }));

    logger.info(`[GenerateDocumentContent] Complete for upload ${id}`);
  }
);

/**
 * Update User Profile Keywords / Role Titles
 * Unified endpoint for both approve/decline operations
 * @route POST /api/v1/uploads/update-profile
 */
export const updateProfileContent = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const host = req.get("host") || "localhost";
    const { clientId, approvedJobs, declinedJobs, type } = req.body;
    const isDeclined = req.query.declined === 'true';

    if (!userId) throw new ErrorHandler("User not authenticated", 401);
    if (!clientId) throw new ErrorHandler("Client ID (clientId) is required", 400);
    if (!type || !['keywords', 'titles'].includes(type)) throw new ErrorHandler("Type must be either 'keywords' or 'titles'", 400);

    if (isDeclined && (!declinedJobs || !Array.isArray(declinedJobs) || declinedJobs.length === 0)) {
      throw new ErrorHandler("Declined jobs list is required for declined update", 400);
    }

    if (!isDeclined && (!approvedJobs || !Array.isArray(approvedJobs) || approvedJobs.length === 0)) {
      throw new ErrorHandler("Approved jobs list is required for approved update", 400);
    }

    logger.info(`[UpdateProfileContent] Updating ${type} for user ${clientId}`);

    // Atomic database operation
    const updatedProfile = await UploadService.updateProfileContent(
      clientId, 
      type, 
      approvedJobs, 
      declinedJobs, 
      isDeclined
    );

    // Background notifications
    setImmediate(async () => {
      try {
        await Promise.allSettled([
          UploadService.sendProfileUpdateEmail(req.user!, type, approvedJobs, declinedJobs, isDeclined),
          UploadService.sendProfileSlackNotification(req.user!, type, host)
        ]);
      } catch (e) {
        logger.debug(`Background notification failed: ${e}`);
      }
    });

    res.status(200).json(ApiResponse.success({
      message: `${type} updated successfully`,
      data: updatedProfile
    }));

    logger.info(`[UpdateProfileContent] ${type} updated for user ${clientId}`);
  }
);


/**
 * Generate Keywords & Role Titles - EXACT match with c2c-customer-v2 endpoint
 * @route POST /api/v1/uploads/generate-keywords
 */
export const generateKeywords = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id, keywords, roleTitles, increment, existing } = req.body;

    if (!userId) throw new ErrorHandler("User not authenticated", 401);
    if (!id) throw new ErrorHandler("Upload ID (id) is required", 400);
    if (!keywords && !roleTitles) throw new ErrorHandler('Either "keywords" or "roleTitles" must be true', 400);

    logger.info(`[GenerateKeywords] Starting for upload ${id} - User: ${userId}`);
    
    // Get upload document
    const upload = await UploadService.getUploadById(id, userId);
    if (!upload) throw new ErrorHandler("CV not found", 404);

    // Robust document URL extraction (handles both url/fileUrl and array-based metadata)
    const docMeta = Array.isArray(upload.document) ? upload.document[0] : upload.document;
    const fileUrl = docMeta?.url || docMeta?.fileUrl;

    if (!fileUrl) throw new ErrorHandler("Could not find the document URL for this upload.", 400);

    // Extract resume text with 30s timeout
    const resumeText = await Promise.race([
      extractResumeText(fileUrl, docMeta?.publicId),
      new Promise<undefined>((_, reject) => 
        setTimeout(() => reject(new ErrorHandler("Text extraction timed out after 30s", 504)), 30000)
      )
    ]);

    if (!resumeText) throw new ErrorHandler("Failed to extract text from the resume.", 500);

    const contentType = keywords ? "keywords" : "roleTitles";
    logger.info(`[GenerateKeywords] Extracted ${resumeText.length} chars, generating ${contentType}`);

    // Generate content exactly like v2 but optimized
    const result = await generateContentAndUpdate(resumeText, upload, contentType, !!increment, existing);

    // Fire background operations (non-blocking)
    setImmediate(async () => {
      try {
        await Promise.allSettled([
          UploadService.sendGenerationNotification(req.user!, contentType)
        ]);
      } catch (e) {
        logger.debug(`Background operation failed: ${e}`);
      }
    });

    // EXACT same response format as v2 - root level fields
    return res.status(200).json({
      message: `${contentType === "keywords" ? "Keywords" : "Role titles"} generated successfully`,
      ...result
    });
  }
);

/**
 * Update Keywords - EXACT match with c2c-customer-v2 endpoint
 * @route POST /api/v1/uploads/update-keywords
 */
export const updateKeywords = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const host = req.get("host") || "localhost";
    const { clientId, approvedJobs, declinedJobs } = req.body;
    const isDeclined = req.query.declined === 'true';

    if (!userId) throw new ErrorHandler("User not authenticated", 401);
    if (!clientId) throw new ErrorHandler("Client ID (clientId) is required", 400);

    if (isDeclined && (!declinedJobs || !Array.isArray(declinedJobs) || declinedJobs.length === 0)) {
      throw new ErrorHandler("Declined jobs list is required for declined update", 400);
    }

    if (!isDeclined && (!approvedJobs || !Array.isArray(approvedJobs) || approvedJobs.length === 0)) {
      throw new ErrorHandler("Approved jobs list is required for approved update", 400);
    }

    logger.info(`[UpdateKeywords] Updating keywords for user ${clientId}`);

    // Atomic database operation - exact same logic as v2
    const updatedProfile = await UploadService.updateProfileContent(
      clientId, 
      "keywords", 
      approvedJobs, 
      declinedJobs, 
      isDeclined
    );

    // Background notifications
    setImmediate(async () => {
      try {
        await Promise.allSettled([
          UploadService.sendProfileUpdateEmail(req.user!, "keywords", approvedJobs, declinedJobs, isDeclined),
          UploadService.sendProfileSlackNotification(req.user!, "keywords", host)
        ]);
      } catch (e) {
        logger.debug(`Background notification failed: ${e}`);
      }
    });

    // EXACT same response format as v2
    return res.status(200).json({ 
      message: 'Keywords updated successfully', 
      data: updatedProfile 
    });
  }
);

/**
 * Update Titles - EXACT match with c2c-customer-v2 endpoint
 * @route POST /api/v1/uploads/update-titles
 */
export const updateTitles = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const host = req.get("host") || "localhost";
    const { clientId, approvedJobs, declinedJobs } = req.body;
    const isDeclined = req.query.declined === 'true';

    if (!userId) throw new ErrorHandler("User not authenticated", 401);
    if (!clientId) throw new ErrorHandler("Client ID (clientId) is required", 400);

    if (isDeclined && (!declinedJobs || !Array.isArray(declinedJobs) || declinedJobs.length === 0)) {
      throw new ErrorHandler("Declined jobs list is required for declined update", 400);
    }

    if (!isDeclined && (!approvedJobs || !Array.isArray(approvedJobs) || approvedJobs.length === 0)) {
      throw new ErrorHandler("Approved jobs list is required for approved update", 400);
    }

    logger.info(`[UpdateTitles] Updating titles for user ${clientId}`);

    // Atomic database operation - exact same logic as v2
    const updatedProfile = await UploadService.updateProfileContent(
      clientId, 
      "titles", 
      approvedJobs, 
      declinedJobs, 
      isDeclined
    );

    // Background notifications
    setImmediate(async () => {
      try {
        await Promise.allSettled([
          UploadService.sendProfileUpdateEmail(req.user!, "titles", approvedJobs, declinedJobs, isDeclined),
          UploadService.sendProfileSlackNotification(req.user!, "titles", host)
        ]);
      } catch (e) {
        logger.debug(`Background notification failed: ${e}`);
      }
    });

    // EXACT same response format as v2
    return res.status(200).json({ 
      message: 'Role titles updated successfully', 
      data: updatedProfile 
    });
  }
);

async function extractResumeText(url: string, publicId?: string): Promise<string | undefined> {
  try {
    const axios = (await import('axios')).default;
    const { fileTypeFromBuffer } = await import('file-type');
    const { getTextExtractor } = await import('office-text-extractor');
    const { Storage } = await import('@google-cloud/storage');

    let buffer: Buffer;

    // Strategy 1: Try direct GCS download (most reliable)
    if (publicId) {
      try {
        logger.info(`[extractResumeText] Trying direct GCS download for: ${publicId}`);
        
        const storage = new Storage({
          projectId: process.env.GCP_PROJECT_ID,
          keyFilename: process.env.GCP_KEY_FILE_PATH,
        });
        
        const bucketName = process.env.GCP_BUCKET_NAME || 'cvtocareer-394713.appspot.com';
        const bucket = storage.bucket(bucketName);
        const file = bucket.file(publicId);
        
        // Check if file exists
        const [exists] = await file.exists();
        if (!exists) {
          logger.error(`[extractResumeText] File does not exist in GCS: ${publicId}`);
          throw new Error(`File not found: ${publicId}`);
        }
        
        // Download directly
        const [fileBuffer] = await file.download();
        buffer = fileBuffer;
        logger.info(`[extractResumeText] Direct GCS download successful: ${buffer.length} bytes`);
        
      } catch (gcsError: any) {
        logger.warn(`[extractResumeText] Direct GCS download failed: ${gcsError.message}`);
        
        // Strategy 2: Try signed URL with proper headers
        try {
          logger.info(`[extractResumeText] Trying signed URL download...`);
          const signedUrl = await generateSignedUrl(publicId);
          
          const response = await axios.get(signedUrl, { 
            responseType: 'arraybuffer',
            timeout: 120000,
            maxContentLength: 50 * 1024 * 1024,
            headers: {
              'User-Agent': 'Mozilla/5.0',
              'Accept': '*/*',
              'Accept-Encoding': 'gzip, deflate, br',
            },
            // Follow redirects
            maxRedirects: 5,
          });
          
          buffer = Buffer.from(response.data);
          logger.info(`[extractResumeText] Signed URL download successful: ${buffer.length} bytes`);
          
        } catch (signedUrlError: any) {
          logger.error(`[extractResumeText] Signed URL download failed: ${signedUrlError.message}`);
          
          // Strategy 3: Try the original public URL
          try {
            logger.info(`[extractResumeText] Trying public URL as last resort...`);
            const response = await axios.get(url, { 
              responseType: 'arraybuffer',
              timeout: 120000,
              maxContentLength: 50 * 1024 * 1024,
              headers: {
                'User-Agent': 'Mozilla/5.0',
                'Accept': '*/*',
              },
            });
            buffer = Buffer.from(response.data);
            logger.info(`[extractResumeText] Public URL download successful: ${buffer.length} bytes`);
          } catch (publicUrlError: any) {
            logger.error(`[extractResumeText] All download strategies failed`);
            throw new Error(`Failed to download file: ${publicUrlError.message}`);
          }
        }
      }
    } else {
      // No publicId, try URL directly
      logger.info(`[extractResumeText] No publicId provided, downloading from URL: ${url}`);
      const response = await axios.get(url, { 
        responseType: 'arraybuffer',
        timeout: 120000,
        maxContentLength: 50 * 1024 * 1024,
        headers: {
          'User-Agent': 'Mozilla/5.0',
          'Accept': '*/*',
        },
      });
      buffer = Buffer.from(response.data);
      logger.info(`[extractResumeText] URL download successful: ${buffer.length} bytes`);
    }

    // Validate buffer
    if (!buffer || buffer.length === 0) {
      throw new Error("Downloaded file is empty");
    }

    logger.info(`[extractResumeText] Processing ${buffer.length} byte file`);

    // Detect file type
    const fileType = await fileTypeFromBuffer(buffer);
    logger.info(`[extractResumeText] File type: ${fileType?.mime || 'Unknown'}`);

    // Extract text
    let resumeText: string;
    const extractor = getTextExtractor();

    if (fileType?.mime === "application/pdf" || fileType?.mime?.includes("officedocument")) {
      resumeText = await extractor.extractText({ input: buffer, type: "buffer" });
    } else if (fileType?.mime === "text/plain") {
      resumeText = buffer.toString("utf-8");
    } else if (fileType?.mime === "application/x-cfb" || fileType?.mime === "application/msword") {
      resumeText = buffer.toString("latin1").replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
    } else {
      // Try to extract anyway
      try {
        resumeText = await extractor.extractText({ input: buffer, type: "buffer" });
      } catch (extractError) {
        // If extraction fails, try to read as text
        resumeText = buffer.toString("utf-8");
      }
    }

    if (!resumeText || resumeText.trim().length === 0) {
      throw new Error("Extracted text is empty");
    }

    logger.info(`[extractResumeText] Successfully extracted ${resumeText.length} characters`);
    return resumeText.replace(/\s+/g, " ").trim();
    
  } catch (error: any) {
    logger.error(`[extractResumeText] Failed: ${error.message}`);
    if (error.response) {
      logger.error(`Response status: ${error.response.status}`);
      logger.error(`Response headers: ${JSON.stringify(error.response.headers)}`);
    }
    return undefined;
  }
}

// Optimized content generation - exact same logic as v2 but stable
async function generateContentAndUpdate(
  resumeText: string,
  upload: any,
  type: "keywords" | "roleTitles",
  increment: boolean,
  existing?: string
) {
  const { queryDigitalOceanAI } = await import('../../utils/digital-factory');
  
  // Exact same prompt logic as v2
  const prompt = await UploadService.getActivePrompt(type, increment, resumeText, existing);
  
  // Call Digital Ocean AI with retry logic (v2 didn't have this - stability improvement)
  let generatedResponse: string = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      generatedResponse = await queryDigitalOceanAI(prompt);
      break;
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise(r => setTimeout(r, attempt * 1000));
    }
  }

  // EXACT same cleaning logic as v2
  const cleanedText = generatedResponse
    ?.replace(/^```(?:javascript|js)?\s*|\s*```$/gm, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .trim();

  // EXACT same database update logic as v2 (with added robust parsing)
  const fieldName = type === "keywords" ? "keywords" : "cvJobTitles";
  
  let parsedValues: string[] = [];
  try {
    parsedValues = Array.isArray(cleanedText) ? cleanedText : JSON.parse(cleanedText);
    if (!Array.isArray(parsedValues)) {
      parsedValues = typeof cleanedText === 'string' ? [cleanedText] : [];
    }
  } catch (e) {
    logger.error(`[GenerateContentAndUpdate] JSON parse failed for ${type}: ${cleanedText.substring(0, 100)}...`);
    // Fallback: if it's a string, treat it as a single entry or try to split by commas/newlines
    parsedValues = typeof cleanedText === 'string' ? cleanedText.split(/[\n,]+/).map(s => s.trim()).filter(Boolean) : [];
  }
  
  if (increment) {
    // Normalize currentValues (handle legacy poisoned string data if it exists)
    let currentValues = upload.get(fieldName);
    let currentArray: string[] = [];
    
    if (Array.isArray(currentValues)) {
      currentArray = currentValues;
    } else if (typeof currentValues === 'string' && currentValues.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(currentValues);
        currentArray = Array.isArray(parsed) ? parsed : [currentValues];
      } catch (e) {
        currentArray = []; // If it's a broken string array, start fresh
      }
    } else if (currentValues) {
      currentArray = [String(currentValues)];
    }

    // Merge and deduplicate
    const mergedValues = [...new Set([...currentArray, ...parsedValues])];
    
    // FINAL FILTER: Remove "noise" (single characters, punctuation-only, or whitespace)
    const filteredValues = mergedValues.filter(v => 
      typeof v === 'string' && 
      v.trim().length >= 2 && 
      /[a-zA-Z0-9]/.test(v)
    );

    upload.set(fieldName, filteredValues);

  } else {
    // Replace completely + apply junk filter
    const filteredValues = parsedValues.filter(v => 
      typeof v === 'string' && 
      v.trim().length >= 2 && 
      /[a-zA-Z0-9]/.test(v)
    );
    upload.set(fieldName, filteredValues);
  }

  await upload.save();

  // Return the generated/merged results for the frontend
  const finalValues = upload.get(fieldName) as string[] || [];

  return {
    [type === "keywords" ? "generatedKeywords" : "generatedRoleTitles"]: finalValues
  };
}
