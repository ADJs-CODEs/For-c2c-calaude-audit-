import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { User } from "../models/v1/user.model";
import { Upload } from "../models/v1/upload.model";
import { UploadRecycle } from "../models/v1/upload-recycle.model";
import { Profile } from "../models/v1/profile.model";
import { getFullName, getFrontendUrl } from "../utils/helpers";
import { SlackService } from "./slack.service";
import { getEnvironmentFromHost } from "../utils/slack-helpers";
import { sendMail } from "../config/sendGrid";
import { TEAM_EMAIL } from "../config/env";
import { UserProgressProcessor, progressValues } from "../utils/user-progress-processor";
import {
  SlackChannel,
  SlackNode,
  SlackProvider,
  SlackSeverity,
  SlackEventType,
  UploadStatus,
  UploadSource,
  UploadType,
} from "../utils/enum";
import { DocumentFile, CvDataPoints } from "../types/userdocument.types";
import path from "path";
import {
  updateClientDocumentInDrive,
} from "../events/eventHandlers";
import { saveToTeamDrive } from "../utils/gDriveClient";
import {
  uploadBufferToStorage,
  deleteFileFromStorage,
  generateUniqueFilename,
  getMimeTypeFromExtension,
  UploadResult,
} from "../utils/fileUpload";

const logger = getServiceLogger("upload-service");
const mailDirectory = path.resolve(__dirname, "../views/emails");

// Type definitions
export interface UploadDocumentPayload {
  userId?: string;
  type: UploadType;
  document: DocumentFile;
  status?: UploadStatus;
  source?: UploadSource;
  cvDataPoints?: CvDataPoints;
  cvJobTitles?: string[];
  keywords?: string[];
}

export interface UploadFilters {
  check?: string;
  isdeleted?: string;
  did?: string;
  restore?: string;
  default?: string;
}

// Helper function to transform payload to array
export const payloadObjToArray = (payload: any, userId?: string): UploadDocumentPayload[] => {
  const result: UploadDocumentPayload[] = [];

  if (payload.document) {
    result.push({
      userId,
      type: payload.type,
      document: payload.document,
      status: UploadStatus.PENDING,
      source: UploadSource.CLIENT,
    });
  }

  // Handle multiple documents
  for (const key of Object.keys(payload)) {
    if (key.startsWith("document") && payload[key]) {
      result.push({
        userId,
        type: payload[`type${key.replace("document", "")}`] || payload.type,
        document: payload[key],
        status: UploadStatus.PENDING,
        source: UploadSource.CLIENT,
      });
    }
  }

  return result;
};

/**
 * Upload Service - Handles all document upload operations
 */
export class UploadService {
  /**
   * Create new document uploads
   */
  static async createUploads(
    userId: string,
    payload: any,
    isDefault?: string
  ): Promise<Upload[]> {
    logger.info(`[CreateUploads] User ${userId} uploading documents`);

    // Transform payload to array of documents
    const docsToUpload = payloadObjToArray(payload, userId).map((doc: any) => {
      doc.source = UploadSource.CLIENT;
      return doc;
    });

    if (docsToUpload.length === 0) {
      throw new ErrorHandler("No documents provided", 400);
    }

    // Create uploads
    const uploads = await Upload.bulkCreate(docsToUpload);
    logger.info(`[CreateUploads] Created ${uploads.length} document(s) for user ${userId}`);

    // Handle default CV type
    if (isDefault && uploads.length > 0) {
      for (const upload of uploads) {
        if (upload.type === "resume") {
          const existingData = (upload.cvDataPoints || {}) as Partial<CvDataPoints>;
          upload.cvDataPoints = {
            cvType: "default",
            contactInformation: existingData.contactInformation || "",
            professionalSummary: existingData.professionalSummary || "",
            workExperience: existingData.workExperience || [],
            education: existingData.education || [],
            skills: existingData.skills || [],
            achievements: existingData.achievements || [],
            certificationsLicenses: existingData.certificationsLicenses || [],
            relevantProjects: existingData.relevantProjects || [],
            languages: existingData.languages || [],
            professionalAssociationsVolunteerWork: existingData.professionalAssociationsVolunteerWork || [],
          };
          upload.isDefault = true;
          await upload.save();
        }
      }
    }

    // Update user document upload status
    await User.update({ isDocumentUploaded: true }, { where: { id: userId } });

    // Upload to Google Drive if profile has role
    await this.uploadToDrive(userId, uploads);

    return uploads;
  }

  /**
   * Upload documents to Google Drive
   */
  static async uploadToDrive(userId: string, uploads: Upload[]): Promise<void> {
    const userProfile = await Profile.findOne({ where: { userId } });

    if (userProfile?.role) {
      try {
        for (const upload of uploads) {
          await updateClientDocumentInDrive(upload.id);
        }
        logger.info(`[UploadToDrive] Documents uploaded to Drive for user ${userId}`);
      } catch (error) {
        logger.error(`[UploadToDrive] Failed: ${error instanceof Error ? error.message : "Unknown error"}`);
      }
    }

    // Also save to team email drive (non-blocking — errors are logged but do not fail the upload)
    setImmediate(async () => {
      try {
        const user = await User.findByPk(userId, { attributes: ["firstName", "lastName"] });
        if (!user) return;

        const clientName = getFullName(user);
        for (const upload of uploads) {
          const doc = upload.document;
          if (doc?.publicId && doc?.name) {
            await saveToTeamDrive(clientName, {
              publicId: doc.publicId,
              name: doc.name,
              mimeType: doc.mimeType || "application/octet-stream",
            });
          }
        }
        logger.info(`[UploadToDrive] Team drive save complete for user ${userId}`);
      } catch (error) {
        logger.error(`[UploadToDrive] Team drive save failed: ${error instanceof Error ? error.message : "Unknown error"}`);
      }
    });
  }

  /**
   * Send upload notification emails
   */
  static async sendUploadNotifications(user: User, adminEmail: string): Promise<void> {
    setImmediate(async () => {
      try {
        const fullName = getFullName(user);
        const frontendUrl = getFrontendUrl();

        // User notification
        await sendMail({
          email: user.email,
          subject: "Document Upload Received",
          templateName: "document-upload-user.ejs",
          templateDir: mailDirectory,
          templateData: {
            name: user.firstName,
            frontendUrl,
            currentYear: new Date().getFullYear(),
          },
        });

        // Admin notification
        await sendMail({
          email: adminEmail,
          subject: `Document Upload Received from ${fullName}`,
          templateName: "document-upload-admin.ejs",
          templateDir: mailDirectory,
          templateData: {
            name: fullName,
            email: user.email,
            link: `${frontendUrl}/admin-dashboard/users/${user.id}`,
            frontendUrl,
            currentYear: new Date().getFullYear(),
          },
        });

        logger.info(`[SendUploadNotifications] Notifications sent for user ${user.id}`);
      } catch (error) {
        logger.error(`[SendUploadNotifications] Failed: ${error}`);
      }
    });
  }

  /**
   * Send Slack notification for upload
   */
  static async sendUploadSlackNotification(user: User, host: string): Promise<void> {
    setImmediate(async () => {
      try {
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: "Document upload received",
          type: SlackEventType.DOCUMENT_UPLOAD,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          location: getEnvironmentFromHost(host),
          body: `${user.firstName} (Email: ${user.email}) has uploaded a Resume/Cover Letter.\nImmediate impact: Documents saved and stakeholders notified.`,
          host,
        });
        logger.info(`[SendUploadSlackNotification] Slack notification sent for user ${user.id}`);
      } catch (error) {
        logger.error(`[SendUploadSlackNotification] Failed: ${error}`);
      }
    });
  }

  /**
   * Get upload status for user
   */
  static async getUploadStatus(userId: string): Promise<boolean> {
    const userUploads = await Upload.findOne({ where: { userId } });
    return !!userUploads;
  }

  /**
   * Get all uploads for user
   */
  static async getUserUploads(userId: string): Promise<Upload[]> {
    return Upload.findAll({ where: { userId } });
  }

  /**
   * Get deleted uploads for user
   */
  static async getDeletedUploads(userId: string): Promise<UploadRecycle[]> {
    return UploadRecycle.findAll({ where: { userId } });
  }

  /**
   * Update upload document
   */
  static async updateUpload(
    uploadId: string,
    userId: string,
    payload: any,
    adminEmail: string,
    host: string
  ): Promise<Upload> {
    const docToUpdate = payloadObjToArray(payload, undefined)[0];
    docToUpdate.status = UploadStatus.PENDING;

    const updatedDoc = await Upload.update(docToUpdate, {
      where: { id: uploadId },
      returning: true,
    });

    if (!updatedDoc) {
      throw new ErrorHandler("Could not update document", 404);
    }

    // Send update notifications
    await this.sendUpdateNotifications(
      { id: userId, email: payload.email, firstName: payload.firstName } as User,
      adminEmail,
      host
    );

    logger.info(`[UpdateUpload] Document ${uploadId} updated`);
    return updatedDoc[1][0];
  }

  /**
   * Update upload status only
   */
  static async updateUploadStatus(uploadId: string, status: UploadStatus): Promise<Upload> {
    const updatedDoc = await Upload.update({ status }, { where: { id: uploadId }, returning: true });

    if (!updatedDoc) {
      throw new ErrorHandler("Could not update document status", 404);
    }

    logger.info(`[UpdateUploadStatus] Document ${uploadId} status updated to ${status}`);
    return updatedDoc[1][0];
  }

  /**
   * Restore deleted upload
   */
  static async restoreUpload(uploadId: string): Promise<Upload> {
    const deletedDoc = await UploadRecycle.findByPk(uploadId);

    if (!deletedDoc) {
      throw new ErrorHandler("Document not found in recycle bin", 404);
    }

    const restoredDoc = await Upload.create({
      userId: deletedDoc.userId,
      type: deletedDoc.type,
      status: deletedDoc.status,
      document: deletedDoc.document,
      source: deletedDoc.source,
      cvDataPoints: deletedDoc.cvDataPoints,
      cvJobTitles: deletedDoc.cvJobTitles,
      keywords: deletedDoc.keywords,
    });

    await deletedDoc.destroy();

    logger.info(`[RestoreUpload] Document ${uploadId} restored`);
    return restoredDoc;
  }

  /**
   * Send update notification emails
   */
  static async sendUpdateNotifications(user: User, adminEmail: string, host: string): Promise<void> {
    setImmediate(async () => {
      try {
        const fullName = getFullName(user);
        const frontendUrl = getFrontendUrl();

        // User notification
        await sendMail({
          email: user.email,
          subject: "Document Update Received",
          templateName: "document-update-user.ejs",
          templateDir: mailDirectory,
          templateData: {
            name: user.firstName,
            frontendUrl,
            currentYear: new Date().getFullYear(),
          },
        });

        // Admin notification
        await sendMail({
          email: adminEmail,
          subject: `Document Update Received from ${fullName}`,
          templateName: "document-update-admin.ejs",
          templateDir: mailDirectory,
          templateData: {
            userName: fullName,
            userEmail: user.email,
            userLink: `${frontendUrl}/admin-dashboard/users/${user.id}`,
            currentYear: new Date().getFullYear(),
          },
        });

        // Slack notification
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: "Document update received",
          type: SlackEventType.DOCUMENT_UPDATE,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          location: getEnvironmentFromHost(host),
          body: `${user.firstName} (Email: ${user.email}) has updated a Resume/Cover Letter via the web portal.\nImmediate impact: User record updated with new document version.`,
          host,
        });

        logger.info(`[SendUpdateNotifications] Notifications sent for user ${user.id}`);
      } catch (error) {
        logger.error(`[SendUpdateNotifications] Failed: ${error}`);
      }
    });
  }

  /**
   * Delete single upload
   */
  static async deleteUpload(
    uploadId: string,
    user: User,
    host: string
  ): Promise<Upload> {
    const deletedDoc = await Upload.findByPk(uploadId);

    if (!deletedDoc) {
      throw new ErrorHandler("Document not found", 404);
    }

    // Move to recycle bin
    await UploadRecycle.create({
      userId: deletedDoc.userId,
      type: deletedDoc.type,
      status: deletedDoc.status,
      document: deletedDoc.document,
      source: deletedDoc.source,
      isDeleted: true,
      cvDataPoints: deletedDoc.cvDataPoints,
      cvJobTitles: deletedDoc.cvJobTitles,
      keywords: deletedDoc.keywords,
    });

    // Delete from uploads
    await deletedDoc.destroy();

    // Send Slack notification
    setImmediate(async () => {
      try {
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: "Document deleted",
          type: SlackEventType.SYSTEM_NOTIFICATION,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          location: getEnvironmentFromHost(host),
          body: `${user.firstName} (Email: ${user.email}) has deleted a document from their profile.\nDocument: ${deletedDoc.document?.name || "Unknown"}\nImmediate impact: Document moved to Recycle Bin.`,
          host,
        });
        logger.info(`[DeleteUpload] Slack notification sent for document ${uploadId}`);
      } catch (error) {
        logger.error(`[DeleteUpload] Slack notification failed: ${error}`);
      }
    });

    logger.info(`[DeleteUpload] Document ${uploadId} deleted for user ${user.id}`);
    return deletedDoc;
  }

  /**
   * Delete multiple uploads
   */
  static async deleteMultipleUploads(
    uploadIds: string[],
    user: User,
    host: string
  ): Promise<string[]> {
    const deletedDocs: string[] = [];

    for (const id of uploadIds) {
      const doc = await Upload.findByPk(id);
      if (!doc) continue;

      // Move to recycle bin
      await UploadRecycle.create({
        userId: doc.userId,
        type: doc.type,
        status: doc.status,
        document: doc.document,
        source: doc.source,
        isDeleted: true,
        cvDataPoints: doc.cvDataPoints,
        cvJobTitles: doc.cvJobTitles,
        keywords: doc.keywords,
      });

      // Delete from uploads
      await doc.destroy();

      deletedDocs.push(doc.document?.name || "Unknown");
    }

    // Send Slack notification
    setImmediate(async () => {
      try {
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: "Multiple documents deleted",
          type: SlackEventType.SYSTEM_NOTIFICATION,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          location: getEnvironmentFromHost(host),
          body: `${user.firstName} (Email: ${user.email}) has deleted the following documents:\n${deletedDocs.join("\n")}\nImmediate impact: Documents moved to Recycle Bin.`,
          host,
        });
        logger.info(`[DeleteMultipleUploads] Slack notification sent for user ${user.id}`);
      } catch (error) {
        logger.error(`[DeleteMultipleUploads] Slack notification failed: ${error}`);
      }
    });

    logger.info(`[DeleteMultipleUploads] ${deletedDocs.length} documents deleted for user ${user.id}`);
    return deletedDocs;
  }

  /**
   * Get single upload by ID
   */
  static async getUploadById(uploadId: string, userId: string): Promise<Upload> {
    const upload = await Upload.findOne({
      where: { id: uploadId, userId },
    });

    if (!upload) {
      throw new ErrorHandler("Document not found", 404);
    }

    return upload;
  }

  /**
   * Get deleted upload by ID from recycle bin
   */
  static async getDeletedUploadById(uploadId: string, userId: string): Promise<UploadRecycle> {
    const upload = await UploadRecycle.findOne({
      where: { id: uploadId, userId },
    });

    if (!upload) {
      throw new ErrorHandler("Document not found in recycle bin", 404);
    }

    return upload;
  }

  /**
   * Permanently delete upload from recycle bin
   */
  static async permanentDelete(
    uploadId: string,
    user: User,
    host: string
  ): Promise<void> {
    const deletedDoc = await UploadRecycle.findByPk(uploadId);

    if (!deletedDoc) {
      throw new ErrorHandler("Document not found in recycle bin", 404);
    }

    const docName = deletedDoc.document?.name || "Unknown";

    await deletedDoc.destroy();

    // Send Slack notification
    setImmediate(async () => {
      try {
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: "Document permanently deleted",
          type: SlackEventType.SYSTEM_NOTIFICATION,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          location: getEnvironmentFromHost(host),
          body: `${user.firstName} (Email: ${user.email}) has permanently deleted a document.\nDocument: ${docName}\nImmediate impact: Document removed from system permanently.`,
          host,
        });
        logger.info(`[PermanentDelete] Slack notification sent for document ${uploadId}`);
      } catch (error) {
        logger.error(`[PermanentDelete] Slack notification failed: ${error}`);
      }
    });

    logger.info(`[PermanentDelete] Document ${uploadId} permanently deleted for user ${user.id}`);
  }

  /**
   * Empty recycle bin for user
   */
  static async emptyRecycleBin(
    userId: string,
    user: User,
    host: string
  ): Promise<number> {
    const deletedDocs = await UploadRecycle.findAll({ where: { userId } });
    const count = deletedDocs.length;

    if (count === 0) {
      return 0;
    }

    await UploadRecycle.destroy({ where: { userId } });

    // Send Slack notification
    setImmediate(async () => {
      try {
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: "Recycle bin emptied",
          type: SlackEventType.SYSTEM_NOTIFICATION,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          location: getEnvironmentFromHost(host),
          body: `${user.firstName} (Email: ${user.email}) has emptied their recycle bin.\nDocuments removed: ${count}\nImmediate impact: All deleted documents removed from system permanently.`,
          host,
        });
        logger.info(`[EmptyRecycleBin] Slack notification sent for user ${userId}`);
      } catch (error) {
        logger.error(`[EmptyRecycleBin] Slack notification failed: ${error}`);
      }
    });

    logger.info(`[EmptyRecycleBin] ${count} documents permanently deleted for user ${userId}`);
    return count;
  }

  /**
   * Get all uploads with pagination and filters
   */
  static async getAllUploads(
    filters: UploadFilters,
    page: number = 1,
    limit: number = 10
  ): Promise<{ uploads: Upload[]; total: number; page: number; totalPages: number }> {
    const offset = (page - 1) * limit;
    const whereClause: any = {};

    // Apply filters
    if (filters.isdeleted === "true") {
      whereClause.isDeleted = true;
    }

    if (filters.did) {
      whereClause.id = filters.did;
    }

    const { count, rows } = await Upload.findAndCountAll({
      where: whereClause,
      limit,
      offset,
      order: [["createdAt", "DESC"]],
    });

    return {
      uploads: rows,
      total: count,
      page,
      totalPages: Math.ceil(count / limit),
    };
  }

  /**
   * Bulk update upload status - validates ownership for all uploads
   * Only updates uploads that belong to the specified user
   */
  static async bulkUpdateStatus(
    uploadIds: string[],
    status: UploadStatus,
    userId?: string
  ): Promise<Upload[]> {
    const updatedUploads: Upload[] = [];

    for (const id of uploadIds) {
      // Scope query to userId if provided (ownership enforcement)
      const whereClause: any = { id };
      if (userId) {
        whereClause.userId = userId;
      }
      const upload = await Upload.findOne({ where: whereClause });
      if (upload) {
        upload.status = status;
        await upload.save();
        updatedUploads.push(upload);
      }
    }

    logger.info(`[BulkUpdateStatus] ${updatedUploads.length} documents status updated to ${status}`);
    return updatedUploads;
  }

  /**
   * Upload a file to Firebase Storage and create upload record
   */
  static async uploadFile(
    userId: string,
    file: {
      name: string;
      data: Buffer;
      mimetype: string;
      size: number;
    },
    type: UploadType,
    isDefault?: string
  ): Promise<Upload> {
    logger.info(`[UploadFile] User ${userId} uploading file: ${file.name}`);

    // Generate unique filename
    const uniqueFilename = generateUniqueFilename(file.name);
    const folder = `documents/${userId}`;

    // Upload to Firebase Storage
    const uploadResult = await uploadBufferToStorage(file.data, uniqueFilename, {
      folder,
      mimeType: file.mimetype,
    });

    // Create document object
    const documentData: DocumentFile = {
      url: uploadResult.url,
      publicId: uploadResult.publicId,
      name: file.name,
      size: uploadResult.size,
      mimeType: uploadResult.mimeType,
    };

    // Create upload record
    const upload = await Upload.create({
      userId,
      type,
      document: documentData,
      status: UploadStatus.PENDING,
      source: UploadSource.CLIENT,
    });

    // Handle default CV type
    if (isDefault && type === UploadType.RESUME) {
      upload.cvDataPoints = {
        cvType: "default",
        contactInformation: "",
        professionalSummary: "",
        workExperience: [],
        education: [],
        skills: [],
        achievements: [],
        certificationsLicenses: [],
        relevantProjects: [],
        languages: [],
        professionalAssociationsVolunteerWork: [],
      };
      upload.isDefault = true;
      await upload.save();
    }

    // Update user document upload status
    await User.update({ isDocumentUploaded: true }, { where: { id: userId } });

    // Upload to Google Drive if profile has role
    await this.uploadToDrive(userId, [upload]);

    logger.info(`[UploadFile] File uploaded successfully: ${upload.id}`);
    return upload;
  }

  /**
   * Upload multiple files to Firebase Storage
   */
  static async uploadMultipleFiles(
    userId: string,
    files: Array<{
      name: string;
      data: Buffer;
      mimetype: string;
      size: number;
    }>,
    types: UploadType[],
    isDefault?: string
  ): Promise<Upload[]> {
    logger.info(`[UploadMultipleFiles] User ${userId} uploading ${files.length} files`);

    const uploads: Upload[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const type = types[i] || UploadType.OTHER_DOCS;
      const upload = await this.uploadFile(userId, file, type, isDefault);
      uploads.push(upload);
    }

    return uploads;
  }

  /**
   * Delete file from Firebase Storage by publicId
   */
  static async deleteFile(publicId: string): Promise<void> {
    try {
      await deleteFileFromStorage(publicId);
      logger.info(`[DeleteFile] File deleted from storage: ${publicId}`);
    } catch (error) {
      logger.warn(`[DeleteFile] Could not delete file ${publicId}: ${error}`);
    }
  }

  /**
   * Check if user has any uploads
   */
  static async hasUploads(userId: string): Promise<boolean> {
    const count = await Upload.count({ where: { userId } });
    return count > 0;
  }

  /**
   * Count uploads by type for user
   */
  static async countUploadsByType(userId: string): Promise<Record<string, number>> {
    const uploads = await Upload.findAll({
      where: { userId },
      attributes: ["type"],
    });

    const counts: Record<string, number> = {
      resume: 0,
      coverletter: 0,
      certificate: 0,
      otherDocs: 0,
    };

    for (const upload of uploads) {
      if (counts[upload.type] !== undefined) {
        counts[upload.type]++;
      }
    }

    return counts;
  }

  /**
   * Set a specific CV/Resume as the default
   */
  static async setDefaultCV(userId: string, uploadId: string): Promise<Upload> {
    logger.info(`[SetDefaultCV] Setting upload ${uploadId} as default for user ${userId}`);

    // Find the upload to set as default
    const uploadToSet = await Upload.findOne({
      where: { id: uploadId, userId, type: UploadType.RESUME },
    });

    if (!uploadToSet) {
      throw new ErrorHandler("Resume not found or does not belong to user", 404);
    }

    // Remove default status from all other resumes for this user
    await Upload.update(
      { isDefault: false },
      { where: { userId, type: UploadType.RESUME, isDefault: true } }
    );

    // Set the new default
    uploadToSet.isDefault = true;
    await uploadToSet.save();

    logger.info(`[SetDefaultCV] Successfully set upload ${uploadId} as default for user ${userId}`);
    return uploadToSet;
  }

  /**
   * Get the default CV/Resume for a user
   */
  static async getDefaultCV(userId: string): Promise<Upload | null> {
    return Upload.findOne({
      where: { userId, type: UploadType.RESUME, isDefault: true },
    });
  }

  /**
   * Update document titles
   */
  static async updateDocumentTitles(
    userId: string,
    updates: Array<{ id: string; name: string }>,
    user: User,
    host: string
  ): Promise<{ uploads: Upload[]; count: number }> {
    logger.info(`[UpdateDocumentTitles] User ${userId} updating ${updates.length} document title(s)`);

    const updatedUploads: Upload[] = [];

    // Process each update
    for (const update of updates) {
      const { id, name } = update;

      // Get the upload to verify ownership
      const upload = await this.getUploadById(id, userId);

      // Store old name for Slack notification
      const oldName = upload.document?.name || "Unknown";

      // Update the document name
      const updatedDocument = {
        ...upload.document,
        name: name.trim(),
      };

      // Update the upload with new document name
      await Upload.update(
        { document: updatedDocument },
        { where: { id, userId } }
      );

      // Fetch the updated upload
      const updatedUpload = await Upload.findByPk(id);
      if (updatedUpload) {
        updatedUploads.push(updatedUpload);
      }

      logger.info(`[UpdateDocumentTitles] Updated title for upload ${id} from "${oldName}" to "${name}"`);

      // Send Slack notification for title change
      setImmediate(async () => {
        try {
          await SlackService.notify({
            node: SlackNode.MESSAGING,
            provider: SlackProvider.SYSTEM,
            severity: SlackSeverity.INFO,
            trigger: "Document title updated",
            type: SlackEventType.SYSTEM_NOTIFICATION,
            channel: SlackChannel.TOWN_CRIER,
            teamMentions: "CSM",
            location: getEnvironmentFromHost(host),
            body: `${user.firstName} (Email: ${user.email}) has updated a document title.\nDocument: ${oldName}\nNew Title: ${name.trim()}\nImmediate impact: Document title changed in the system.`,
            host,
          });
          logger.info(`[UpdateDocumentTitles] Slack notification sent for document ${id} title update`);
        } catch (error) {
          logger.error(`[UpdateDocumentTitles] Slack notification failed: ${error}`);
        }
      });
    }

    logger.info(`[UpdateDocumentTitles] User ${userId} updated ${updatedUploads.length} document title(s)`);
    return { uploads: updatedUploads, count: updatedUploads.length };
  }

  /**
   * Get active prompt configuration (with in-memory caching)
   */
  private static promptCache: { data: any; timestamp: number } | null = null;
  static async getActivePrompt(
    type: "keywords" | "roleTitles",
    increment: boolean,
    resumeText: string,
    existing?: string
  ): Promise<string> {
    // Cache prompts for 5 minutes
    if (!this.promptCache || Date.now() - this.promptCache.timestamp > 5 * 60 * 1000) {
      const { VCS, VCSPrompt } = await import('../models/v1/keyword-population.model');
      const foundVCS = await VCS.findOne({ where: { active: true } });
      if (!foundVCS) throw new ErrorHandler("Active prompt configuration not found", 500);
      
      const foundPrompt = await VCSPrompt.findByPk(foundVCS.activePromptId);
      if (!foundPrompt) throw new ErrorHandler("Prompt document not found", 500);

      this.promptCache = {
        data: this.splitPromptIntoSections(foundPrompt.prompt),
        timestamp: Date.now()
      };
    }

    const sections = this.promptCache.data;
    let basePrompt = increment
      ? type === "keywords" ? sections.keywordsIncrementPrompt : sections.roleTitleIncrementPrompt
      : type === "keywords" ? sections.keywordsPrompt : sections.roleTitlePrompt;

    basePrompt = basePrompt.replace(/\{\{.*?\}\}/g, "");
    const existingContent = existing ? `\nPreviously generated ${type}: ${existing}` : "";
    
    return `${basePrompt}\n\n${resumeText}${existingContent}`;
  }

  /**
   * Split prompt into sections
   */
  private static splitPromptIntoSections(input: string) {
    const roleTitleIncrementMarker = "[/*Role title increment prompt*/]";
    const keywordsIncrementMarker = "[/*Keywords increment prompt*/]";
    const keywordsMarker = "[/*Keywords prompt*/]";

    const roleTitleIncrementIndex = input.indexOf(roleTitleIncrementMarker);
    const keywordsIncrementIndex = input.indexOf(keywordsIncrementMarker, roleTitleIncrementIndex);
    const keywordsIndex = input.indexOf(keywordsMarker);

    return {
      roleTitlePrompt: (keywordsIndex !== -1 ? input.substring(0, keywordsIndex) : input).trim(),
      keywordsPrompt: keywordsIndex !== -1 && roleTitleIncrementIndex !== -1
        ? input.substring(keywordsIndex + keywordsMarker.length, roleTitleIncrementIndex).trim()
        : "",
      roleTitleIncrementPrompt: roleTitleIncrementIndex !== -1 && keywordsIncrementIndex !== -1
        ? input.substring(roleTitleIncrementIndex + roleTitleIncrementMarker.length, keywordsIncrementIndex).trim()
        : "",
      keywordsIncrementPrompt: keywordsIncrementIndex !== -1
        ? input.substring(keywordsIncrementIndex + keywordsIncrementMarker.length).trim()
        : ""
    };
  }

  /**
   * Send generation notification
   */
  static async sendGenerationNotification(user: User, type: string): Promise<void> {
    setImmediate(async () => {
      try {
        await sendMail({
          email: user.email,
          subject: `${type === "keywords" ? "Keywords" : "Role Titles"} Generated Successfully`,
          templateName: "content-generated.ejs",
          templateDir: mailDirectory,
          templateData: { name: user.firstName, type }
        });
        logger.info(`[SendGenerationNotification] Email sent to ${user.email}`);
      } catch (e) {
        logger.error(`Notification failed: ${e}`);
      }
    });
  }

  /**
   * Update profile content (keywords / titles)
   */
  static async updateProfileContent(
    clientId: string,
    type: "keywords" | "titles",
    approvedJobs: string[],
    declinedJobs: string[],
    isDeclined: boolean
  ): Promise<any> {
    const user = await User.findByPk(clientId);
    if (!user) throw new ErrorHandler("User not found", 404);

    let profile;

    if (!user.profileId) {
      // Create new profile
      const profileData = isDeclined
        ? { [`${type}Excluded`]: declinedJobs }
        : { [type]: approvedJobs };

      profile = await Profile.create(profileData);
      user.profileId = profile.id;
      await user.save();
    } else {
      profile = await Profile.findByPk(user.profileId);
      if (!profile) throw new ErrorHandler("User profile not found", 404);

      // Update existing profile
      if (isDeclined) {
        // Remove from main list, add to excluded
        const currentItems = profile[type] || [];
        const currentExcluded = profile[`${type}Excluded`] || [];
        
        await profile.update({
          [type]: currentItems.filter((item: string) => !declinedJobs.includes(item)),
          [`${type}Excluded`]: [...new Set([...currentExcluded, ...declinedJobs])]
        });
      } else {
        // Add to main list, remove from excluded
        const currentItems = profile[type] || [];
        const currentExcluded = profile[`${type}Excluded`] || [];
        
        await profile.update({
          [type]: [...new Set([...currentItems, ...approvedJobs])],
          [`${type}Excluded`]: currentExcluded.filter((item: string) => !approvedJobs.includes(item))
        });
      }
    }

    return profile;
  }

  /**
   * Send profile update email notification
   */
  static async sendProfileUpdateEmail(
    user: User,
    type: string,
    approvedJobs: string[],
    declinedJobs: string[],
    isDeclined: boolean = false
  ): Promise<void> {
    setImmediate(async () => {
      try {
        // Send confirmation to user
        await sendMail({
          email: user.email,
          subject: `${type} Updated Successfully`,
          templateName: "profile-update.ejs",
          templateDir: mailDirectory,
          templateData: {
            name: user.firstName,
            type,
            dataList: approvedJobs,
            excludeDatalist: declinedJobs
          }
        });

        // Send notification to team
        const fullName = getFullName(user);
        await sendMail({
          email: TEAM_EMAIL,
          subject: `Profile Update – ${fullName} updated their ${type}`,
          templateName: "profile-update.ejs",
          templateDir: mailDirectory,
          templateData: {
            name: `Team (from ${fullName})`,
            type,
            dataList: approvedJobs,
            excludeDatalist: declinedJobs
          }
        });

        // Update user progress
        const progressProcessor = new UserProgressProcessor();
        await progressProcessor.updateUserProgress(
          user.id,
          isDeclined ? progressValues.DOCUMENTS_DECLINED : progressValues.DOCUMENTS_ACCEPTED
        );
        logger.info(`User progress updated to ${isDeclined ? "DOCUMENTS_DECLINED" : "DOCUMENTS_ACCEPTED"} for user: ${user.id}`);
      } catch (e) {
        logger.debug(`Email notification failed: ${e}`);
      }
    });
  }

  /**
   * Send profile update slack notification
   */
  static async sendProfileSlackNotification(user: User, type: string, host: string): Promise<void> {
    setImmediate(async () => {
      try {
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: `${type} updated`,
          type: SlackEventType.SYSTEM_NOTIFICATION,
          channel: SlackChannel.CRY_WOLF,
          teamMentions: "CSM",
          location: getEnvironmentFromHost(host),
          body: `${user.firstName} ${user.lastName} (Email: ${user.email}) has updated their ${type}.`,
          host
        });
      } catch (e) {
        logger.debug(`Slack notification failed: ${e}`);
      }
    });
  }
}
