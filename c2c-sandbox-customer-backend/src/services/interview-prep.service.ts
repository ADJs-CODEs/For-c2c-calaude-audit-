import formidable from "formidable";
import fs from "fs";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import { getServiceLogger } from "../utils/createLogger";
import { storageConfig } from "../config/storage";
import { uploadToFirebaseAdmin, deleteFromFirebaseAdmin } from "../utils/firebaseUpload";
import { InterviewPrepEvidence } from "../models/v1/interview-prep-evidence.model";

const logger = getServiceLogger("interview-prep-service");

/**
 * Evidence item interface
 */
export interface EvidenceItem {
  id?: string;
  filename: string;
  originalName: string;
  url: string;
  fileType: string;
  size: number;
  uploadedAt?: string;
  uploadedBy: string;
  storagePath: string;
  storageType: string;
  isUrl: boolean;
  prepId?: string;
  sessionId?: string;
}

/**
 * Upload result interface
 */
export interface UploadResult {
  items: EvidenceItem[];
  metadata: {
    totalFiles: number;
    totalSize: number;
    containsUrls: boolean;
    uploadedAt: string;
  };
}

/**
 * Parse multipart form data using formidable
 */
export const parseInterviewPrepForm = (
  req: any
): Promise<{ fields: any; files: any }> => {
  return new Promise((resolve, reject) => {
    logger.info("[ParseForm] Starting form parsing...");

    // Ensure upload directory exists
    storageConfig.evidence.ensureUploadDir();
    logger.info(`[ParseForm] Upload directory: ${storageConfig.evidence.uploadDir}`);

    const form = formidable({
      multiples: true,
      maxFileSize: storageConfig.evidence.maxSize,
      uploadDir: storageConfig.evidence.uploadDir,
      keepExtensions: true,
      filename: (_name, _ext, part) => {
        const uniqueId = uuidv4();
        const safeName = part.originalFilename?.replace(/[^a-zA-Z0-9.-]/g, "_") || "file";
        return `${uniqueId}_${safeName}`;
      },
    });

    form.parse(req, (err: any, fields: any, files: any) => {
      if (err) {
        logger.error(`[ParseForm] Error: ${err.message}`);
        reject(err);
      } else {
        logger.info(
          `[ParseForm] Success - Fields: ${Object.keys(fields).length}, Files: ${Object.keys(files).length}`
        );
        resolve({ fields, files });
      }
    });
  });
};

/**
 * Process a single file and upload to Firebase
 */
export const processFileUpload = async (
  file: formidable.File,
  userId: string,
  sessionId?: string
): Promise<EvidenceItem> => {
  logger.info(`[ProcessFile] Validating file: ${file.originalFilename}`);
  storageConfig.evidence.validateFile(file);

  if (!file.filepath || !file.originalFilename) {
    throw new Error("Invalid file data");
  }

  logger.info(`[ProcessFile] Reading file buffer: ${file.filepath}`);

  // Check if file exists
  if (!fs.existsSync(file.filepath)) {
    throw new Error(`File not found at path: ${file.filepath}`);
  }

  const buffer = fs.readFileSync(file.filepath);
  logger.info(`[ProcessFile] Buffer read: ${buffer.length} bytes`);

  // Upload to Firebase using Admin SDK
  logger.info("[ProcessFile] Uploading to Firebase...");
  const firebaseResult = await uploadToFirebaseAdmin(
    buffer,
    userId,
    file.originalFilename,
    sessionId
  );
  logger.info(`[ProcessFile] Firebase upload success: ${firebaseResult.downloadURL}`);

  const evidenceItem: EvidenceItem = {
    filename: file.originalFilename,
    originalName: file.originalFilename,
    url: firebaseResult.downloadURL,
    fileType: path.extname(file.originalFilename).substring(1).toLowerCase(),
    size: file.size || buffer.length,
    uploadedAt: new Date().toISOString(),
    uploadedBy: userId,
    storagePath: firebaseResult.path,
    storageType: "firebase",
    isUrl: false,
    sessionId,
  };

  // Clean up local temp file
  logger.info("[ProcessFile] Cleaning up temp file...");
  try {
    if (fs.existsSync(file.filepath)) {
      fs.unlinkSync(file.filepath);
      logger.info("[ProcessFile] Temp file cleaned");
    }
  } catch (cleanupError) {
    logger.warn(`[ProcessFile] Failed to cleanup temp file: ${cleanupError}`);
  }

  return evidenceItem;
};

/**
 * Cleanup temp file
 */
export const cleanupTempFile = (filePath: string) => {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      logger.info(`[Cleanup] Temp file cleaned: ${filePath}`);
    }
  } catch (error) {
    logger.warn(`[Cleanup] Failed to cleanup temp file: ${error}`);
  }
};

/**
 * Upload interview prep evidence files and save to database
 */
export const uploadInterviewPrepEvidence = async (
  userId: string,
  fields: any,
  files: any
): Promise<UploadResult> => {
  const evidenceItems: EvidenceItem[] = [];
  const sessionId = fields.sessionId?.toString() || undefined;
  const prepId = fields.prepId?.toString() || undefined;

  // Process uploaded files
  if (files.evidenceFiles) {
    const fileArray = Array.isArray(files.evidenceFiles)
      ? files.evidenceFiles
      : [files.evidenceFiles];

    logger.info(`[UploadEvidence] Processing ${fileArray.length} file(s)`);

    for (const file of fileArray) {
      try {
        const evidenceItem = await processFileUpload(file, userId, sessionId);
        evidenceItem.prepId = prepId;
        evidenceItems.push(evidenceItem);
      } catch (fileError: any) {
        // Cleanup on error
        cleanupTempFile(file.filepath);
        throw new Error(`File ${file.originalFilename}: ${fileError.message}`);
      }
    }
  }

  // Process URLs
  const evidenceUrls = fields.evidenceUrls
    ? Array.isArray(fields.evidenceUrls)
      ? fields.evidenceUrls
      : [fields.evidenceUrls]
    : [];
  logger.info(`[UploadEvidence] Processing URLs: ${evidenceUrls.length}`);

  for (const url of evidenceUrls) {
    if (url && url.toString().trim()) {
      evidenceItems.push({
        filename: "external_url",
        originalName: "External URL",
        url: url.toString().trim(),
        fileType: "url",
        size: 0,
        uploadedAt: new Date().toISOString(),
        uploadedBy: userId,
        storagePath: `url/${userId}/${uuidv4()}`,
        storageType: "url",
        isUrl: true,
        prepId,
        sessionId,
      });
    }
  }

  logger.info(`[UploadEvidence] Upload complete. Total items: ${evidenceItems.length}`);

  // Save all evidence items to database
  const savedItems: EvidenceItem[] = [];
  for (const item of evidenceItems) {
    const saved = await InterviewPrepEvidence.create({
      userId,
      filename: item.filename,
      originalName: item.originalName,
      url: item.url,
      fileType: item.fileType,
      size: item.size,
      storagePath: item.storagePath,
      storageType: item.storageType,
      isUrl: item.isUrl,
      prepId: item.prepId,
      sessionId: item.sessionId,
    });
    
    savedItems.push({
      id: saved.id,
      filename: saved.filename,
      originalName: saved.originalName,
      url: saved.url,
      fileType: saved.fileType,
      size: saved.size,
      uploadedAt: saved.createdAt.toISOString(),
      uploadedBy: saved.userId,
      storagePath: saved.storagePath,
      storageType: saved.storageType,
      isUrl: saved.isUrl,
      prepId: saved.prepId || undefined,
      sessionId: saved.sessionId || undefined,
    });
  }

  return {
    items: savedItems,
    metadata: {
      totalFiles: savedItems.length,
      totalSize: savedItems.reduce((sum, item) => sum + item.size, 0),
      containsUrls: savedItems.some((item) => item.isUrl || item.fileType === "url"),
      uploadedAt: new Date().toISOString(),
    },
  };
};

/**
 * Get interview prep evidence for a user
 */
export const getUserInterviewPrepEvidence = async (
  userId: string,
  prepId?: string,
  sessionId?: string
): Promise<{ evidence: EvidenceItem[]; count: number }> => {
  const whereClause: any = { userId };
  
  if (prepId) {
    whereClause.prepId = prepId;
  }
  
  if (sessionId) {
    whereClause.sessionId = sessionId;
  }

  const evidenceRecords = await InterviewPrepEvidence.findAll({
    where: whereClause,
    order: [["createdAt", "DESC"]],
  });

  const evidence: EvidenceItem[] = evidenceRecords.map((record) => ({
    id: record.id,
    filename: record.filename,
    originalName: record.originalName,
    url: record.url,
    fileType: record.fileType,
    size: record.size,
    uploadedAt: record.createdAt.toISOString(),
    uploadedBy: record.userId,
    storagePath: record.storagePath,
    storageType: record.storageType,
    isUrl: record.isUrl,
    prepId: record.prepId || undefined,
    sessionId: record.sessionId || undefined,
  }));

  logger.info(`[GetEvidence] Retrieved ${evidence.length} evidence items for user ${userId}`);

  return {
    evidence,
    count: evidence.length,
  };
};

/**
 * Get single evidence by ID
 */
export const getEvidenceById = async (
  userId: string,
  evidenceId: string
): Promise<EvidenceItem | null> => {
  const record = await InterviewPrepEvidence.findOne({
    where: { id: evidenceId, userId },
  });

  if (!record) {
    return null;
  }

  return {
    id: record.id,
    filename: record.filename,
    originalName: record.originalName,
    url: record.url,
    fileType: record.fileType,
    size: record.size,
    uploadedAt: record.createdAt.toISOString(),
    uploadedBy: record.userId,
    storagePath: record.storagePath,
    storageType: record.storageType,
    isUrl: record.isUrl,
    prepId: record.prepId || undefined,
    sessionId: record.sessionId || undefined,
  };
};

/**
 * Delete interview prep evidence
 */
export const deleteInterviewPrepEvidence = async (
  userId: string,
  evidenceId: string
): Promise<{ id: string; storagePath: string }> => {
  // Find the evidence record
  const record = await InterviewPrepEvidence.findOne({
    where: { id: evidenceId, userId },
  });

  if (!record) {
    throw new Error("Evidence record not found");
  }

  // Delete from Firebase if it's a stored file (not URL)
  if (record.storageType === "firebase" && record.storagePath) {
    try {
      await deleteFromFirebaseAdmin(record.storagePath);
      logger.info(`[DeleteEvidence] Deleted from Firebase: ${record.storagePath}`);
    } catch (error) {
      logger.warn(`[DeleteEvidence] Failed to delete from Firebase: ${error}`);
      // Continue with database deletion even if Firebase deletion fails
    }
  }

  // Delete the database record
  await record.destroy();

  logger.info(`[DeleteEvidence] User ${userId} deleted evidence: ${evidenceId}`);

  return { id: record.id, storagePath: record.storagePath };
};

/**
 * Delete all evidence for a user (optionally filtered by prepId or sessionId)
 */
export const deleteAllEvidence = async (
  userId: string,
  prepId?: string,
  sessionId?: string
): Promise<number> => {
  const whereClause: any = { userId };
  
  if (prepId) {
    whereClause.prepId = prepId;
  }
  
  if (sessionId) {
    whereClause.sessionId = sessionId;
  }

  const records = await InterviewPrepEvidence.findAll({
    where: whereClause,
  });

  // Delete from Firebase for each record
  for (const record of records) {
    if (record.storageType === "firebase" && record.storagePath) {
      try {
        await deleteFromFirebaseAdmin(record.storagePath);
      } catch (error) {
        logger.warn(`[DeleteAllEvidence] Failed to delete from Firebase: ${error}`);
      }
    }
  }

  // Delete all from database
  const deleted = await InterviewPrepEvidence.destroy({
    where: whereClause,
  });

  logger.info(`[DeleteAllEvidence] User ${userId} deleted ${deleted} evidence items`);

  return deleted;
};