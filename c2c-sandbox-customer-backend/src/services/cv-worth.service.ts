import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { Upload } from "../models/v1/upload.model";
import { User } from "../models/v1/user.model";
import axios from "axios";
import { getTextExtractor } from "office-text-extractor";
import { fileTypeFromBuffer } from "file-type";
import { queryDigitalOceanAI } from "../utils/digital-factory";

const logger = getServiceLogger("cv-worth-service");

export interface CvWorthResult {
  market_worth: {
    currency: string;
    range_low: number;
    range_high: number;
    confidence_score: number;
  };
  key_factors: string[];
  position_recommendations: string[];
  skill_gaps: string[];
}

/**
 * CV Worth Service - Handles CV market worth calculation
 */
export class CvWorthService {
  /**
   * Get all resumes/CVs for a user
   */
  static async getUserResumes(userId: string): Promise<Upload[]> {
    logger.info(`[GetUserResumes] Retrieving resumes for user ${userId}`);

    try {
      // Find all non-deleted resume uploads for the user
      const resumes = await Upload.findAll({
        where: {
          userId,
          type: "resume",
          isDeleted: false,
        },
        order: [["createdAt", "DESC"]],
        include: [
          {
            model: User,
            as: "user",
            attributes: ["id", "firstName", "lastName", "email"],
          },
        ],
      });

      logger.info(`[GetUserResumes] Found ${resumes.length} resumes for user ${userId}`);
      return resumes;

    } catch (error) {
      logger.error(`[GetUserResumes] Failed to retrieve resumes: ${error}`);
      throw new ErrorHandler("Failed to retrieve resumes", 500);
    }
  }

  /**
   * Calculate CV market worth for a user
   */
  static async calculateCvWorth(userId: string): Promise<CvWorthResult> {
    logger.info(`[CalculateCvWorth] Calculating CV worth for user ${userId}`);

    try {
      // Find the user
      const user = await User.findByPk(userId);
      if (!user) {
        throw new ErrorHandler("User not found", 404);
      }

      // Find the user's CV document
      let upload = await Upload.findOne({
        where: { userId, type: "resume", isDefault: true },
      });

      // If no default CV found, find the most recently uploaded CV
      if (!upload) {
        upload = await Upload.findOne({
          where: { userId, type: "resume" },
          order: [["createdAt", "DESC"]],
        });

        // set the most recent CV as default for future reference
        if (upload) {
          upload.isDefault = true;
          await upload.save();
        }
      }

      if (!upload) {
        throw new ErrorHandler("No CV document found", 404);
      }

      if (!upload.document.url) {
        throw new ErrorHandler("Document URL is missing", 400);
      }

      // Extract CV text from the document
      const cvText = await this.extractCvText(upload.document.url);

      // Calculate market worth using AI
      const result = await this.analyzeCVWithAI(cvText, user.country);

      logger.info(`[CalculateCvWorth] Successfully calculated CV worth for user ${userId}`);
      return result;

    } catch (error) {
      logger.error(`[CalculateCvWorth] Failed to calculate CV worth: ${error}`);
      throw new ErrorHandler("Failed to calculate CV worth", 500);
    }
  }

  /**
   * Extract CV text from document URL
   */
  private static async extractCvText(documentUrl: string): Promise<string> {
    logger.info(`[ExtractCvText] Extracting text from document: ${documentUrl}`);

    try {
      // Download the document with 120s timeout (increased for heavy files)
      const response = await axios.get(documentUrl, { 
        responseType: 'arraybuffer',
        timeout: 120000,
        maxContentLength: 100 * 1024 * 1024,
      });
      const buffer = response.data;
      logger.info(`[ExtractCvText] Downloaded ${buffer.length} bytes`);

      // Determine file type
      const fileType = await fileTypeFromBuffer(buffer);
      logger.info(`[ExtractCvText] File type detected: ${fileType?.mime}`);

      let textContent = '';

      // Extract text from the already-downloaded buffer (avoid re-downloading)
      const extractor = getTextExtractor();
      
      if (fileType?.mime === "application/x-cfb" || fileType?.mime === "application/msword") {
        // Legacy .doc format
        textContent = buffer.toString("latin1").replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
      } else {
        // Use office-text-extractor on the buffer (avoids a second network download)
        textContent = await Promise.race([
          extractor.extractText({ input: buffer, type: "buffer" }),
          new Promise<string>((_, reject) =>
            setTimeout(() => reject(new Error("Text extraction timeout")), 180000)
          ),
        ]);
      }

      logger.info(`[ExtractCvText] Extracted text content length: ${textContent.length}`);
      return textContent.substring(0, 5000);
    } catch (error) {
      logger.error(`[ExtractCvText] Failed to extract CV text: ${error}`);
      throw new ErrorHandler("Failed to extract CV text", 500);
    }
  }

  /**
   * Analyze CV with AI to calculate market worth
   */
  private static async analyzeCVWithAI(cvText: string, country: string): Promise<CvWorthResult> {
    logger.info(`[AnalyzeCVWithAI] Analyzing CV for market worth in ${country}`);

    try {
      // Construct the prompt similar to the frontend implementation
      const prompt = `
        Analyze this CV and calculate market worth value for a professional in ${country}. 
        Consider:
        1. Work experience (years, seniority, industry)
        2. Education/certifications
        3. Technical skills
        4. Soft skills
        5. Career progression
        6. Industry standards in ${country}
        7. Cost of living and market salaries in ${country}
        8. Major achievements
    
        Use the appropriate currency code (eg USD AUD NGN) and Australian should be only AUD not A$ strictly for ${country}.
    
        CV Content:
        ${cvText}
    
        Respond in very very strict JSON format (no extra spaces or characters) with the following structure numbers should not be formatted with ,  :
    
        {
          "market_worth": {
            "currency": "[currency]",
            "range_low": [number],
            "range_high": [number],
            "confidence_score": [0-100]
          },
          "key_factors": ["..."],
          "position_recommendations": ["..."],
          "skill_gaps": ["..."]
        }
      `;

      // Use Digital Ocean AI (similar to frontend implementation)
      const response = await this.queryDigitalOceanAI(prompt);
      
      // Parse the response
      const cleanResponse = response.replace(/```(?:json)?\s*|\s*```/gi, "").trim();
      const jsonMatch = cleanResponse.match(/\{[\s\S]*\}/);
      
      if (!jsonMatch) {
        throw new Error("AI response does not contain valid JSON");
      }

      const jsonString = jsonMatch[0];
      const result: CvWorthResult = JSON.parse(jsonString);

      if (!result.market_worth || !result.key_factors) {
        throw new Error("Invalid AI response structure");
      }

      logger.info(`[AnalyzeCVWithAI] Successfully analyzed CV with AI`);
      return result;

    } catch (error) {
      logger.error(`[AnalyzeCVWithAI] Failed to analyze CV with AI: ${error}`);
      throw new ErrorHandler("Failed to analyze CV with AI", 500);
    }
  }

  /**
   * Query Digital Ocean AI (similar to frontend implementation)
   */
  private static async queryDigitalOceanAI(prompt: string): Promise<string> {
    // Use the Digital Ocean AI service
    return await queryDigitalOceanAI(prompt);
  }
}