import { InterviewPrepQuestionAnswer } from "../models/v1/interview-prep.model";
import { User } from "../models/v1/user.model";
import { Upload } from "../models/v1/upload.model";
import { InterviewPrepCheckCVPromptCategory } from "../models/v1/interview-prep-category.model";
import { getServiceLogger } from "../utils/createLogger";
import { getSequelize } from "../utils/sequelize";
import { queryDigitalOceanAI } from "../utils/digital-factory";
import { Op } from "sequelize";
import axios from "axios";
// import * as cheerio from "cheerio";
import { getTextExtractor } from "office-text-extractor";
import { fileTypeFromBuffer } from "file-type";
// import got from "got";
import { htmlToText } from "html-to-text";
import ErrorHandler from "../utils/errorHandler";
import {
  buildDefaultAnswerPrompt,
  buildDefaultCheckCvPrompt,
  buildDefaultQuestionPrompt,
} from "../utils/interview-prep-promt";
import path from "path";
import { sendMail } from "../config/sendGrid";
import { chromium } from "playwright";

const logger = getServiceLogger("interview-prep-new-fixed");

/**
 * Service for interview preparation functionality
 */
export class InterviewPrepNewFixedService {
  /**
   * Create interview preparation data using CV ID
   */

  async createInterviewPrep(
    userId: string,
    jobLink: string,
    cvId: string,
    content?: string
  ): Promise<InterviewPrepQuestionAnswer> {
    const sequelize = getSequelize();
    const transaction = await sequelize.transaction();

    try {
      const user = await User.findByPk(userId, { transaction });
      if (!user) throw new Error("User not found");

      if (!cvId) throw new Error("CV ID is required");

      const cv = await Upload.findOne({
        where: { id: cvId, userId, type: "resume", isDeleted: false },
        transaction,
      });

      if (!cv) throw new Error("CV not found or invalid CV ID");

      let jobPage = "";
      if (jobLink) {
        try {
          jobPage = await this.extractPageContent(jobLink);
          logger.info(`[createInterviewPrep] Successfully extracted job page content from ${jobLink}`);
        } catch (err) {
          logger.error("Error extracting job page:", err);
          jobPage = content || "";
          logger.info(`[createInterviewPrep] Falling back to provided content (length: ${jobPage.length})`);
        }
      } else {
        jobPage = content || "";
      }

      const resumeText = await this.extractResume(cv.document?.url || "");
      logger.info(`[createInterviewPrep] Successfully extracted resume content ${resumeText ? `(length: ${resumeText.length})` : ""} from CV ID ${cvId}`);

      const cvCheckPrompt = buildDefaultCheckCvPrompt(resumeText, jobPage);

      const cvCheckRes = await queryDigitalOceanAI(cvCheckPrompt);

      const checkText = cvCheckRes.toString().toLowerCase();


      const qPrompt = await this.buildInterviewPrepQuestionPrompt({
        role: "",
        information: "",
        job_page: jobPage,
        cv_content: resumeText,
      });

      let questions = this.repairIncompleteJson(
        await queryDigitalOceanAI(qPrompt)
      );

      const parsedQuestions = this.safeJsonParse(questions);

      const aPrompt = await this.buildInterviewPrepAnswerPrompt(
        parsedQuestions,
        resumeText
      );

      let interviewJson = this.repairIncompleteJson(
        await queryDigitalOceanAI(aPrompt)
      );

      const interview = this.safeJsonParse(interviewJson);

      const interviewPrep = await InterviewPrepQuestionAnswer.create(
        {
          userId,
          userRole: "",
          jobLink: jobLink || "",
          interviewerInformation: content,
          jobAdvertisement: jobPage,
          requestor: "Client",
          uploadedDocuments: [
            {
              filename: cv.document?.filename || "",
              cloudFilename: cv.document?.cloudFilename || "",
              fileUrl: cv.document?.url || "",
            },
          ],
          interview,
        },
        { transaction }
      );

      await transaction.commit();
      return interviewPrep;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  /**
   * Extract page content from URL
   */
  async extractPageContent(url: string): Promise<string> {
    logger.info("[extractPageContent] Extracting page content from URL:", url);

    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();

      await page.setExtraHTTPHeaders({
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
      });

      await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });

      // Wait for meaningful content to appear
      await page.waitForSelector("body", { timeout: 10000 });

      const html = await page.content();

      let pageContent = htmlToText(html, {
        wordwrap: false,
        selectors: [
          { selector: "script", format: "skip" },
          { selector: "style", format: "skip" },
          { selector: "noscript", format: "skip" },
          { selector: "img", format: "skip" },
          { selector: "a", options: { ignoreHref: true } },
        ],
      });

      pageContent = pageContent
        .replace(/(\r\n|\r|\n){3,}/g, "\n\n")
        .replace(/[ \t\f\v]+/g, " ")
        .trim();

      if (!pageContent) {
        throw new Error("No extractable content found");
      }

      logger.info(`[extractPageContent] Extracted ${pageContent.length} chars`);
      return pageContent.substring(0, 5000);
    } catch (error: any) {
      logger.error("[extractPageContent] Failed:", error?.message || String(error));
      throw new ErrorHandler(
        `Failed to extract page content from URL: ${error?.message}`,
        500
      );
    } finally {
      await browser.close();
    }
  }

  /**
   * Extract resume content from URL
   * @param url
   * @returns
   */
  async extractResume(url: string): Promise<string> {
    logger.info("[extractResume] Extracting resume content from URL:", url);
    try {
      const response = await axios.get(url, { 
        responseType: "arraybuffer",
        timeout: 30000,
      });
      const buffer = response.data;
      logger.info("[extractResume] Buffer Length:", buffer?.length || 0);

      if (!buffer || buffer.length === 0) {
        throw new Error("Empty buffer received from resume URL");
      }

      const fileType = await fileTypeFromBuffer(buffer);
      logger.info("[extractResume] File Type:", fileType?.mime || "unknown");

      if (!fileType) {
        throw new Error("Unable to determine file type from resume");
      }

      let textContent = "";

      if (fileType?.mime === "application/x-cfb") {
        textContent = buffer.toString().replace(/[^\x20-\x7E]/g, "").trim();
        logger.info("[extractResume] CFB Text Length:", textContent?.length || 0);
        if (textContent.length === 0) {
          throw new Error("Empty text content from CFB file");
        }
      } else {
        const extractor = getTextExtractor();
        textContent = await extractor.extractText({
          input: buffer,
          type: "buffer",
        });
        logger.info("[extractResume] Extracted Text Length:", textContent?.length || 0);
        if (textContent.length === 0) {
          throw new Error("Empty text content from document extraction");
        }
      }

      logger.info("[extractResume] Successfully extracted resume content");
      return textContent.substring(0, 5000);
    } catch (error) {
      throw new ErrorHandler("Failed to extract CV text", 500);
    }
  }

  /**
   * Build CV compatibility check prompt (STRICT JSON)
   */
  async buildCheckCvPrompt(
    cvContent: string,
    role: string,
    interviewerInformation: string,
    jobPage: string
  ): Promise<string> {
    return `You are an AI assistant.

  Analyze whether the CV matches the job.

  Return ONLY valid JSON in this format:
  {
    "match": true | false,
    "reason": "short explanation"
  }

  Rules:
  - Do NOT return anything outside JSON
  - Do NOT add text before or after JSON

  CV:
  ${cvContent}

  Role:
  ${role}

  Interviewer Info:
  ${interviewerInformation}

  Job Description:
  ${jobPage}
  `;
  }

  /**
   * Build interview preparation question prompt
   */
  async buildInterviewPrepQuestionPrompt(data: any): Promise<string> {
    logger.info("[buildInterviewPrepQuestionPrompt] Building question prompt with data:", data);
    const categories = await InterviewPrepCheckCVPromptCategory.findAll({
      where: { mode: "question" },
      order: [["index", "ASC"]],
    });

    let promptsStr =
      categories.length > 0
        ? categories
            .map((c: any) => c?.current?.value?.trim())
            .filter(Boolean)
            .join("\n")
        : buildDefaultQuestionPrompt(data);

    Object.keys(data).forEach((k) => {
      const key = k.toLowerCase().replace(/ /g, "_");
      promptsStr = promptsStr.replace(
        new RegExp(`{{${key}}}`, "g"),
        data[k] || ""
      );
    });

    logger.info("[buildInterviewPrepQuestionPrompt] Successfully built question prompt");

    return promptsStr;
  }

  /**
   * Build interview preparation answer prompt
   */
  async buildInterviewPrepAnswerPrompt(
    questions: any[],
    cvContent: string
  ): Promise<string> {
    logger.info("[buildInterviewPrepAnswerPrompt] Building answer prompt with data:", questions);
    const categories = await InterviewPrepCheckCVPromptCategory.findAll({
      where: { mode: "answer" },
      order: [["index", "ASC"]],
    });

    let promptsStr =
      categories.length > 0
        ? categories
            .map((c: any) => c?.current?.value?.trim())
            .filter(Boolean)
            .join("\n")
        : buildDefaultAnswerPrompt({
            questions,
            cv_content: cvContent,
          });

    logger.info("[buildInterviewPrepAnswerPrompt] Successfully built answer prompt");
    return promptsStr
      .replace("{{questions}}", JSON.stringify(questions))
      .replace("{{cv_content}}", cvContent);
  }

  /**
   * Repair incomplete JSON
   */
  repairIncompleteJson(jsonString: string): string {
    if (!jsonString || typeof jsonString !== "string") return "[]";

    try {
      JSON.parse(jsonString);
      return jsonString;
    } catch {
      const match = jsonString.match(/\[[\s\S]*\]/);
      if (match) return match[0];
      return "[]";
    }
  }

  safeJsonParse(str: string): any {
    try {
      return JSON.parse(str);
    } catch {
      return [];
    }
  }

  async getInterviewPrepData(userId: string) {
    return InterviewPrepQuestionAnswer.findAll({
      where: { userId },
      order: [["createdAt", "DESC"]],
    });
  }

  async updateInterviewPrep(userId: string, q: string, payload: any) {
    if (q === "updateQuestionAndAnswers") {
      if (!payload?.interview?.length) {
        throw new Error("Invalid payload");
      }

      return InterviewPrepQuestionAnswer.update(
        { interview: payload.interview },
        {
          where: { id: payload.id, userId },
          returning: true,
        }
      );
    }

    if (q === "emailToClient") {
      const { userId: targetUserId, questions, payload: emailPayload } =
        payload;

      if (!targetUserId || !questions?.length) {
        throw new Error("Invalid payload");
      }

      setImmediate(async () => {
        try {
          await this.sendEmailToClient(targetUserId, questions, emailPayload);
        } catch (err) {
          logger.error("Error sending email to client:", err);
        }
      });

      if (emailPayload?.id) {
        return InterviewPrepQuestionAnswer.update(
          { emailSent: true },
          {
            where: { id: emailPayload.id, userId },
            returning: true,
          }
        );
      }
    }

    throw new Error("Invalid request");
  }

  async deleteInterviewPrep(userId: string, id?: string) {
    if (!id) throw new Error("ID is required");

    return InterviewPrepQuestionAnswer.destroy({
      where: { id, userId },
    });
  }

  async getInterviewPrepCount(userId: string, dataCount: string, period: string) {
    if (dataCount !== "true") throw new Error("Invalid request");

    const now = new Date();
    let startDate = new Date(now);

    const map: any = {
      "last-24-hrs": 1,
      "last-week": 7,
      "last-month": 30,
      "six-months": 180,
    };

    startDate.setDate(now.getDate() - (map[period] || 180));

    return InterviewPrepQuestionAnswer.count({
      where: {
        userId,
        createdAt: { [Op.gte]: startDate },
      },
    });
  }

  async getAllUsers(userId: string) {
    const user = await User.findByPk(userId);

    if (!user || user.role !== "admin") {
      throw new Error("Forbidden");
    }

    return User.findAll({
      attributes: [
        "firstName",
        "lastName",
        "email",
        "role",
        "uniqueId",
        "id",
      ],
    });
  }

  private async sendEmailToClient(
    userId: string,
    questions: any[],
    payload: any
  ) {
    logger.info("Sending email to client for user:", userId);

    const user = await User.findByPk(userId);
    if (!user) {
      throw new Error("User not found");
    }

    const emailOptions = {
      email: user.email,
      subject: "Interview Preparation Questions",
      templateName: "interview-prep-questions.ejs",
      templateDir: path.resolve(__dirname, "../views/emails", ""),
      templateData: {
        questions,
        userName: user.firstName,
        currentYear: new Date().getFullYear(),
      },
    };

    await sendMail(emailOptions);
    logger.info("Email successfully sent to client for user:", userId);
  }
}