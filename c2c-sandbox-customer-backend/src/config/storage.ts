import fs from "fs";
import path from "path";
import { NODE_ENV } from "./env";

export const storageConfig = {
  evidence: {
    // Use /tmp for production (Vercel/serverless environments)
    uploadDir:
      NODE_ENV === "production"
        ? "/tmp/uploads/evidence"
        : path.join(process.cwd(), "public", "uploads", "evidence"),

    allowedTypes: [".pdf", ".doc", ".docx", ".jpg", ".jpeg", ".png", ".gif"],
    maxSize: 10 * 1024 * 1024, // 10MB

    getPublicPath: (filename: string) => `/uploads/evidence/${filename}`,

    validateFile: (file: any) => {
      const ext = path.extname(file.originalFilename || "").toLowerCase();
      if (!storageConfig.evidence.allowedTypes.includes(ext)) {
        throw new Error(`File type ${ext} not allowed`);
      }
      if (file.size > storageConfig.evidence.maxSize) {
        throw new Error("File size exceeds 10MB limit");
      }
      return true;
    },

    ensureUploadDir: () => {
      const dir = storageConfig.evidence.uploadDir;
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    },
  },

  profilePictures: {
    uploadDir:
      NODE_ENV === "production"
        ? "/tmp/uploads/profile-pictures"
        : path.join(process.cwd(), "public", "uploads", "profile-pictures"),

    allowedTypes: [".jpg", ".jpeg", ".png", ".gif", ".webp"],
    maxSize: 5 * 1024 * 1024, // 5MB

    getPublicPath: (filename: string) =>
      `/uploads/profile-pictures/${filename}`,

    validateFile: (file: any) => {
      const ext = path.extname(file.originalFilename || "").toLowerCase();
      if (!storageConfig.profilePictures.allowedTypes.includes(ext)) {
        throw new Error(`File type ${ext} not allowed for profile pictures`);
      }
      if (file.size > storageConfig.profilePictures.maxSize) {
        throw new Error("Profile picture size exceeds 5MB limit");
      }
      return true;
    },

    ensureUploadDir: () => {
      const dir = storageConfig.profilePictures.uploadDir;
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    },
  },

  documents: {
    uploadDir:
      NODE_ENV === "production"
        ? "/tmp/uploads/documents"
        : path.join(process.cwd(), "public", "uploads", "documents"),

    allowedTypes: [
      ".pdf",
      ".doc",
      ".docx",
      ".xls",
      ".xlsx",
      ".txt",
      ".csv",
      ".json",
    ],
    maxSize: 20 * 1024 * 1024, // 20MB

    getPublicPath: (filename: string) => `/uploads/documents/${filename}`,

    validateFile: (file: any) => {
      const ext = path.extname(file.originalFilename || "").toLowerCase();
      if (!storageConfig.documents.allowedTypes.includes(ext)) {
        throw new Error(`File type ${ext} not allowed for documents`);
      }
      if (file.size > storageConfig.documents.maxSize) {
        throw new Error("Document size exceeds 20MB limit");
      }
      return true;
    },

    ensureUploadDir: () => {
      const dir = storageConfig.documents.uploadDir;
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    },
  },
};

/**
 * Initialize all upload directories
 */
export const initializeStorage = () => {
  Object.values(storageConfig).forEach((config) => {
    config.ensureUploadDir();
  });
};

export default storageConfig;