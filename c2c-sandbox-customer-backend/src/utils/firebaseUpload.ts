import bucket from "../config/firebase";
import { getServiceLogger } from "./createLogger";

const logger = getServiceLogger("firebase-upload");

/**
 * Upload files to Firebase Storage using Admin SDK
 * @param fileBuffer - The file buffer to upload
 * @param userId - The ID of the user uploading the file
 * @param originalName - The original filename
 * @param sessionId - Optional session ID for organizing files
 * @returns Object containing url, downloadURL, path, and filename
 */
export const uploadToFirebaseAdmin = async (
  fileBuffer: Buffer,
  userId: string,
  originalName: string,
  sessionId?: string,
): Promise<{
  url: string;
  downloadURL: string;
  path: string;
  filename: string;
}> => {
  try {
    if (!bucket) {
      throw new Error("Firebase Admin SDK not initialized.");
    }

    const timestamp = Date.now();
    const safeFileName = originalName.replace(/[^a-zA-Z0-9.-]/g, "_");
    const fileExtension = originalName.split(".").pop() || "";
    const fileName = `${timestamp}_${safeFileName}`;

    const storagePath = sessionId
      ? `evidence/${userId}/${sessionId}/${fileName}`
      : `evidence/${userId}/temp/${fileName}`;

    // Create file reference
    const file = bucket.file(storagePath);

    // Upload file
    await file.save(fileBuffer, {
      metadata: {
        contentType: getContentType(fileExtension),
        metadata: {
          userId,
          originalName,
          uploadedAt: new Date().toISOString(),
          uploadedBy: userId,
        },
      },
    });

    // Make file publicly accessible
    await file.makePublic();

    // Get public URL
    const publicUrl = `https://storage.googleapis.com/${bucket.name}/${storagePath}`;
    const downloadURL = publicUrl;

    logger.info("Firebase Admin upload successful:", {
      path: storagePath,
      size: fileBuffer.length,
      url: downloadURL,
    });

    return {
      url: downloadURL,
      downloadURL,
      path: storagePath,
      filename: fileName,
    };
  } catch (error: any) {
    logger.error("Firebase Admin upload error:", {
      message: error.message,
      code: error.code,
      userId,
      fileName: originalName,
    });
    throw new Error(`Firebase upload failed: ${error.message}`);
  }
};

/**
 * Delete a file from Firebase Storage
 * @param storagePath - The path of the file to delete
 * @returns boolean indicating success
 */
export const deleteFromFirebaseAdmin = async (
  storagePath: string,
): Promise<boolean> => {
  try {
    if (!bucket) {
      throw new Error("Firebase Admin SDK not initialized.");
    }

    const file = bucket.file(storagePath);
    await file.delete();

    logger.info("Firebase Admin delete successful:", { path: storagePath });
    return true;
  } catch (error: any) {
    logger.error("Firebase Admin delete error:", {
      message: error.message,
      path: storagePath,
    });
    return false;
  }
};

/**
 * Check if a file exists in Firebase Storage
 * @param storagePath - The path of the file to check
 * @returns boolean indicating if file exists
 */
export const fileExistsInFirebase = async (
  storagePath: string,
): Promise<boolean> => {
  try {
    if (!bucket) {
      throw new Error("Firebase Admin SDK not initialized.");
    }

    const file = bucket.file(storagePath);
    const [exists] = await file.exists();
    return exists;
  } catch (error: any) {
    logger.error("Firebase Admin file exists check error:", {
      message: error.message,
      path: storagePath,
    });
    return false;
  }
};

/**
 * Get a signed URL for temporary access to a file
 * @param storagePath - The path of the file
 * @param expiresIn - Expiration time in seconds (default: 1 hour)
 * @returns Signed URL or null if failed
 */
export const getSignedUrl = async (
  storagePath: string,
  expiresIn: number = 3600,
): Promise<string | null> => {
  try {
    if (!bucket) {
      throw new Error("Firebase Admin SDK not initialized.");
    }

    const file = bucket.file(storagePath);
    const [signedUrl] = await file.getSignedUrl({
      action: "read",
      expires: Date.now() + expiresIn * 1000,
    });

    return signedUrl;
  } catch (error: any) {
    logger.error("Firebase Admin signed URL error:", {
      message: error.message,
      path: storagePath,
    });
    return null;
  }
};

/**
 * Get content type based on file extension
 */
function getContentType(extension: string): string {
  const mimeTypes: Record<string, string> = {
    pdf: "application/pdf",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    svg: "image/svg+xml",
    txt: "text/plain",
    csv: "text/csv",
    json: "application/json",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    zip: "application/zip",
  };
  return mimeTypes[extension.toLowerCase()] || "application/octet-stream";
}

export default {
  uploadToFirebaseAdmin,
  deleteFromFirebaseAdmin,
  fileExistsInFirebase,
  getSignedUrl,
};