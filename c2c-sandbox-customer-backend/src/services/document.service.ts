import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { Upload } from "../models/v1/upload.model";
import { CvDataPoints } from "../types/userdocument.types";
import axios from "axios";
import { getTextExtractor } from "office-text-extractor";
import { fileTypeFromBuffer } from "file-type";
import { queryDigitalOceanAI } from "../utils/digital-factory";
import { SlackService } from "./slack.service";
import {
  SlackChannel,
  SlackEventType,
  SlackNode,
  SlackProvider,
  SlackSeverity,
} from "../utils/enum";
import { getEnvironmentFromHost } from "../utils/slack-helpers";

const logger = getServiceLogger("document-service");

// Shorten words prompt (same as frontend)
const SHORTEN_PROMPT = `
Evaluate the comma-separated role titles/keywords below. For each role title/keyword:  
- If it contains more than two words, provide a shorter synonym (no more than two words). The synonym must be a meaningful, key aspect, or concise alternative to the original role title/keyword while retaining its intent and context.  
- If it contains two words or fewer, return it unchanged.  

Rules:  
1. For role titles/keywords with more than two words, replace them with a 2 or one word keyword/role title that is nearest in meaning.  
2. Do NOT use abbreviations.
4. Use Universally recognized acronyms (e.g., "IT", "ML", "AI").  
5. Ensure the number of comma-separated items in the output matches the comma-separated items in input and that the sequence is preserved.  

Examples:  
Input: Cloud Engineer, DevOps Manager, Principal Engineer, Senior Software Engineer, Technical Lead, Site Reliability Engineer, Full Stack Architect, Backend Specialist, Frontend Engineer, Database Administrator, IT Consultant, Systems Analyst, Web Developer, Sr Soft Eng  
Output: Cloud Engineer, DevOps Manager, Principal Engineer, Software Engineer, Technical Lead, Reliability Engineer, Solution Architect, Backend Specialist, Frontend Engineer, Database Admin, IT Consultant, Systems Analyst, Web Developer, Software Engineer  

Input: Data Analyst, Product Manager, Machine Learning Engineer, Technical Project Lead  
Output: Data Analyst, Product Manager, ML Engineer, Project Manager  

Output:  
Return a comma-separated list of role titles/keywords, ensuring the number of items and their sequence match the input. All role titles/keywords must be two words or fewer in the output.

\n\n

`;

export interface ExtractCvDataPointsPayload {
  id: string;
  cvType?: string;
}

export interface CvExtractionResult {
  upload: Upload;
  cvDataPoints: CvDataPoints;
}

/**
 * Document Service - Handles CV data extraction and processing
 */
export class DocumentService {
  /**
   * Extract CV data points from an uploaded document
   */
  static async extractCvDataPoints(
    userId: string,
    payload: ExtractCvDataPointsPayload
  ): Promise<CvExtractionResult> {
    logger.info(`[ExtractCvDataPoints] User ${userId} extracting data points from upload ${payload.id}`);

    // Find the upload document
    const upload = await Upload.findOne({
      where: { id: payload.id, userId, type: "resume" },
    });

    if (!upload) {
      throw new ErrorHandler("Resume not found or does not belong to user", 404);
    }

    // Extract CV data points from the document
    if (!upload.document.url) {
      throw new ErrorHandler("Document URL is missing", 400);
    }
    const cvDataPoints = await this.parseCvDocument(upload.document.url);

    // Update the upload with extracted data points
    upload.cvDataPoints = cvDataPoints;
    await upload.save();

    logger.info(`[ExtractCvDataPoints] Successfully extracted data points from upload ${payload.id}`);
    return { upload, cvDataPoints };
  }

  /**
   * Set CV as default and extract data points
   */
  static async setDefaultCvAndExtractDataPoints(
    userId: string,
    payload: ExtractCvDataPointsPayload
  ): Promise<CvExtractionResult> {
    logger.info(`[SetDefaultCvAndExtractDataPoints] User ${userId} setting upload ${payload.id} as default with cvType ${payload.cvType}`);

    // Find the upload document
    const upload = await Upload.findOne({
      where: { id: payload.id, userId, type: "resume" },
    });

    if (!upload) {
      throw new ErrorHandler("Resume not found or does not belong to user", 404);
    }

    // Set as default CV (remove default status from other resumes)
    await Upload.update(
      { isDefault: false },
      { where: { userId, type: "resume", isDefault: true } }
    );

    upload.isDefault = true;

    // Extract CV data points based on cvType
    let cvDataPoints: CvDataPoints;

    if (payload.cvType === "default") {
      cvDataPoints = {
        cvType: "default",
        contactInformation: "Default contact information",
        professionalSummary: "Default professional summary",
        workExperience: [],
        education: [],
        skills: [],
        achievements: [],
        certificationsLicenses: [],
        relevantProjects: [],
        languages: [],
        professionalAssociationsVolunteerWork: [],
      };
    } else {
      // Extract CV data points from the document
      if (!upload.document.url) {
        throw new ErrorHandler("Document URL is missing", 400);
      }
      cvDataPoints = await this.parseCvDocument(upload.document.url);
    }

    upload.cvDataPoints = cvDataPoints;
    await upload.save();

    logger.info(`[SetDefaultCvAndExtractDataPoints] Successfully set upload ${payload.id} as default with cvType ${payload.cvType}`);
    return { upload, cvDataPoints };
  }

  /**
   * Get extracted CV data points for a user's document
   */
  static async getExtractedCvDataPoints(
    userId: string,
    uploadId: string
  ): Promise<CvDataPoints> {
    logger.info(`[GetExtractedCvDataPoints] User ${userId} retrieving extracted data points from upload ${uploadId}`);

    // Find the upload document
    const upload = await Upload.findOne({
      where: { id: uploadId, userId, type: "resume" },
    });

    if (!upload) {
      throw new ErrorHandler("Resume not found or does not belong to user", 404);
    }

    if (!upload.cvDataPoints) {
      throw new ErrorHandler("No extracted data points found for this document", 404);
    }

    logger.info(`[GetExtractedCvDataPoints] Successfully retrieved extracted data points from upload ${uploadId}`);
    return upload.cvDataPoints;
  }

  /**
   * Get default CV data points for a user
   */
  static async getDefaultCvDataPoints(userId: string): Promise<CvDataPoints | null> {
    logger.info(`[GetDefaultCvDataPoints] User ${userId} retrieving default CV data points`);

    // Find the user's default CV
    const upload = await Upload.findOne({
      where: { userId, type: "resume", isDefault: true },
    });

    if (!upload) {
      logger.info(`[GetDefaultCvDataPoints] No default CV found for user ${userId}`);
      return null;
    }

    if (!upload.cvDataPoints) {
      throw new ErrorHandler("No extracted data points found for default CV", 404);
    }

    logger.info(`[GetDefaultCvDataPoints] Successfully retrieved default CV data points for user ${userId}`);
    return upload.cvDataPoints;
  }

  /**
   * Parse CV document and extract data points
   * Uses the same approach as the frontend implementation
   */
  private static async parseCvDocument(documentUrl: string): Promise<CvDataPoints> {
    logger.info(`[ParseCvDocument] Parsing document: ${documentUrl}`);

    try {
      // 1. Download the document from the URL with 30s timeout
      const response = await axios.get(documentUrl, { 
        responseType: 'arraybuffer',
        timeout: 30000,
      });
      const buffer = response.data;

      // 2. Determine file type
      const fileType = await fileTypeFromBuffer(buffer);
      logger.info(`[ParseCvDocument] File type detected: ${fileType?.mime}`);

      let textContent = '';

      // 3. Extract text content based on file type
      if (fileType?.mime === "application/x-cfb") {
        // Special handling for 'application/x-cfb' as per frontend implementation
        textContent = buffer.toString().replace(/[^\x20-\x7E]/g, "");
      } else {
        // Use office-text-extractor for other file types
        const extractor = getTextExtractor();
        textContent = await extractor.extractText({ input: documentUrl, type: "url" });
      }

      logger.info(`[ParseCvDocument] Extracted text content length: ${textContent.length}`);

      // 4. Use AI to extract structured data from the text
      const cvDataPoints = await this.extractStructuredDataFromText(textContent);

      logger.info(`[ParseCvDocument] Successfully parsed document and extracted data points`);
      return cvDataPoints;

    } catch (error) {
      logger.error(`[ParseCvDocument] Failed to parse document: ${error}`);
      throw new ErrorHandler("Failed to extract CV data points", 500);
    }
  }

  /**
   * Extract structured data from text using AI
   */
  private static async extractStructuredDataFromText(text: string): Promise<CvDataPoints> {
    logger.info(`[ExtractStructuredDataFromText] Extracting structured data from ${text.length} characters of text`);

    try {
      // Construct the prompt to extract structured CV data
      const prompt = `
        Extract structured data from this CV text. Analyze the content and extract the following information:
        
        1. Contact Information - email, phone, address, LinkedIn, etc.
        2. Professional Summary - career objective, summary statement
        3. Work Experience - job titles, companies, dates, descriptions
        4. Education - degrees, institutions, dates, honors
        5. Skills - technical and soft skills
        6. Achievements - awards, accomplishments, recognitions
        7. Certifications/Licenses - professional certifications
        8. Relevant Projects - significant projects with descriptions
        9. Languages - languages spoken
        10. Professional Associations/Volunteer Work - memberships, volunteer experience
        
        CV Content:
        ${text}
        
        Respond in very strict JSON format (no extra spaces or characters) with the following structure:
        
        {
          "cvType": "extracted",
          "contactInformation": "string",
          "professionalSummary": "string",
          "workExperience": [
            {
              "jobTitle": "string",
              "organization": "string", 
              "dates": "string",
              "description": "string"
            }
          ],
          "education": [
            {
              "degree": "string",
              "organization": "string",
              "description": "string",
              "dates": "string"
            }
          ],
          "skills": ["string"],
          "achievements": ["string"],
          "certificationsLicenses": [
            {
              "name": "string",
              "organization": "string",
              "dates": "string",
              "description": "string"
            }
          ],
          "relevantProjects": ["string"],
          "languages": ["string"],
          "professionalAssociationsVolunteerWork": [
            {
              "name": "string",
              "organization": "string",
              "dates": "string",
              "description": "string"
            }
          ]
        }
      `;

      // Use Digital Ocean AI to extract structured data
      const response = await queryDigitalOceanAI(prompt);
      
      // Parse the response
      const cleanResponse = response.replace(/```(?:json)?\s*|\s*```/gi, "").trim();
      const jsonMatch = cleanResponse.match(/\{[\s\S]*\}/);
      
      if (!jsonMatch) {
        throw new Error("AI response does not contain valid JSON");
      }

      const jsonString = jsonMatch[0];
      const result: CvDataPoints = JSON.parse(jsonString);

      if (!result.cvType || !result.contactInformation) {
        throw new Error("Invalid AI response structure");
      }

      logger.info(`[ExtractStructuredDataFromText] Successfully extracted structured data`);
      return result;

    } catch (error) {
      logger.error(`[ExtractStructuredDataFromText] Failed to extract structured data: ${error}`);
      throw new ErrorHandler("Failed to extract structured CV data", 500);
    }
  }

  /**
   * Shorten words/keywords using AI
   */
  static async shortenWords(
    userId: string,
    words: string[],
    user: any,
    host: string
  ): Promise<Array<{ long: string; short: string }>> {
    logger.info(`[ShortenWords] User ${userId} processing ${words.length} words`);

    // Filter words that have more than 2 words
    const kwMap: Record<number, string> = {};
    for (let i = 0; i < words.length; i++) {
      const k = words[i];
      if (typeof k === 'string' && k.split(' ').length > 2) {
        kwMap[i] = k;
      }
    }

    // If no words need shortening, return as-is
    if (Object.keys(kwMap).length === 0) {
      logger.info(`[ShortenWords] No words need shortening for user ${userId}`);
      return words.map((k: string) => ({ long: k, short: k }));
    }

    // Use AI to shorten words
    const aiRes = await queryDigitalOceanAI(SHORTEN_PROMPT + words.join(', '));
    const shortRes = aiRes.split(',');

    const result = shortRes.map((k: string, i: number) => ({
      long: words[i]?.trim(),
      short: words[i]?.split(' ').length > 2 ? shortRes[i]?.trim() : words[i]?.trim()
    }));

    logger.info(`[ShortenWords] Successfully processed ${words.length} words for user ${userId}`);

    // Send Slack notification
    const location = getEnvironmentFromHost(host);
    setImmediate(async () => {
      try {
        await SlackService.notify({
          location,
          host,
          node: SlackNode.AI,
          provider: SlackProvider.DIGITAL_OCEAN_AI,
          severity: SlackSeverity.INFO,
          trigger: "Word shortening request",
          type: SlackEventType.USER_TRIGGERED,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          body: `User ${user.firstName} (Email: ${user.email}) used the word shortening feature.\nWords processed: ${words.length}\nWords shortened: ${Object.keys(kwMap).length}`,
        });
        logger.info(`[ShortenWords] Slack notification sent for user ${userId}`);
      } catch (error: any) {
        logger.error(`[ShortenWords] Failed to send Slack notification: ${error.message}`);
      }
    });

    return result;
  }
}
