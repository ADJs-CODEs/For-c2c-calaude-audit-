import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { Chat } from "../models/v1/chat.model";
import { User } from "../models/v1/user.model";
import { callGradientAgent } from "../utils/digital-factory";
import { sendStandardSlackNotification } from "../utils/slack-helpers";
import { SlackChannel } from "../utils/enum";
import { SlackNode, SlackProvider, SlackSeverity, SlackEventType } from "../utils/enum";
import axios from "axios";
import * as cheerio from "cheerio";
import { chromium } from "playwright";

const logger = getServiceLogger("ai-support-service");

interface MessagePayload {
  role: "user" | "assistant" | "system";
  message: string;
  content?: string;
}

interface SendMessagePayload {
  message: string;
  sessionId: string;
  userId?: string;
  jobUrl?: string;
}

/**
 * Playwright-based scraper for dynamic JS-rendered job boards.
 */
async function scrapeWithPlaywright(url: string): Promise<string | null> {
  let browser = null;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
    });
    const page = await context.newPage();

    // Set a reasonable timeout
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });

    // Scroll to trigger lazy loading
    await page.evaluate(async () => {
      await new Promise<void>((resolve) => {
        let totalHeight = 0;
        const distance = 100;
        const timer = setInterval(() => {
          const scrollHeight = document.body.scrollHeight;
          window.scrollBy(0, distance);
          totalHeight += distance;
          if (totalHeight >= scrollHeight || totalHeight > 5000) {
            clearInterval(timer);
            resolve();
          }
        }, 100);
      });
    });

    // Wait for meaningful visible text
    const indicators = [
      ".job-description",
      "#job-description",
      ".description",
      "#description",
      '[class*="jobDescription"]',
      '[id*="jobDescription"]',
      ".posting-description",
      ".jd-container",
      ".job-details",
    ];

    // Attempt to wait for at least one common indicator if it exists
    await Promise.race([
      ...indicators.map((sel) =>
        page.waitForSelector(sel, { timeout: 2000 }).catch(() => null)
      ),
      page.waitForTimeout(3000),
    ]);

    // Extraction logic
    const extractedText = await page.evaluate(() => {
      const selectors = [
        ".job-description",
        "#job-description",
        ".description",
        "#description",
        '[class*="jobDescription"]',
        '[id*="jobDescription"]',
        ".posting-description",
        ".jd-container",
        ".job-details",
        "main",
        "article",
      ];

      for (const selector of selectors) {
        const element = document.querySelector(selector);
        if (
          element &&
          element.textContent &&
          element.textContent.trim().length > 200
        ) {
          return (element as HTMLElement).innerText;
        }
      }
      return document.body.innerText;
    });

    const cleanedText = extractedText.replace(/\s+/g, " ").trim();
    if (cleanedText.length < 200) return null;

    return cleanedText.substring(0, 5000);
  } catch (error) {
    logger.error("Playwright scraping error:", error);
    return null;
  } finally {
    if (browser) await browser.close();
  }
}

/**
 * Axios + Cheerio fallback for static or simple sites.
 */
async function scrapeWithAxios(url: string): Promise<string | null> {
  try {
    const response = await axios.get(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
      },
      timeout: 15000,
    });

    const $ = cheerio.load(response.data);
    $("script, style, nav, footer, header").remove();

    let text = $("body").text();
    text = text.replace(/\s+/g, " ").trim();

    if (text.length < 200) return null;

    return text.substring(0, 5000);
  } catch (error) {
    logger.error("Axios scraping error:", error);
    return null;
  }
}

/**
 * Extract page content using Axios and Cheerio (primary scraping method)
 */
async function extractPageContent(url: string): Promise<string> {
  try {
    logger.info(`Attempting to scrape URL: ${url}`);
    const response = await axios.get(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
      },
      timeout: 15000,
    });

    logger.info(`Successfully fetched HTML (Status: ${response.status})`);
    const $ = cheerio.load(response.data);

    // Remove unwanted elements
    $(
      "script, style, nav, footer, header, iframe, noscript, svg, img"
    ).remove();

    // Get text content and clean it up
    let pageContent = $("body").text();

    // Clean up whitespace
    pageContent = pageContent
      .replace(/(\r\n|\r|\n){3,}/g, "\n\n") // Collapse 3+ newlines to 2
      .replace(/[ \t\f\v]+/g, " ") // Replace multiple whitespace chars with a single space
      .replace(/\s*\n\s*/g, "\n") // Clean up newlines
      .trim();

    if (pageContent.length < 200) {
      throw new Error("Extracted content is too short");
    }

    return pageContent.substring(0, 5000);
  } catch (error: any) {
    logger.error(`Error during scraping process for ${url}:`, error.message);
    throw new Error(
      `Failed to extract page content from ${url}. Reason: ${error.message}`
    );
  }
}

/**
 * AI Support Service - Handles AI chat operations
 */
export class AISupportService {
  /**
   * Get chat messages by session ID
   */
  static async getChatMessages(sessionId: string): Promise<MessagePayload[]> {
    logger.info(`[GetChatMessages] Retrieving messages for session: ${sessionId}`);

    try {
      const chat = await Chat.findOne({
        where: { sessionId },
      });

      if (!chat) {
        return [];
      }

      return chat.messages || [];
    } catch (error) {
      logger.error(`[GetChatMessages] Failed to retrieve messages: ${error}`);
      throw new ErrorHandler("Failed to retrieve chat messages", 500);
    }
  }

  /**
   * Send a message and get AI response
   */
  static async sendMessage(payload: SendMessagePayload): Promise<{
    success: boolean;
    message: string;
  }> {
    const { message, sessionId, userId, jobUrl: explicitJobUrl } = payload;

    logger.info(`[SendMessage] Processing message for session: ${sessionId}`);

    try {
      // Find or create chat
      let chat = await Chat.findOne({
        where: { sessionId },
      });

      if (!chat) {
        chat = await Chat.create({
          sessionId,
          messages: [],
          clientId: userId,
        });
      }

      // URL Detection
      const urlRegex = /(https?:\/\/[^\s]+)/i;
      const detectedUrl = message.match(urlRegex)?.[0];
      const effectiveUrl = explicitJobUrl || detectedUrl;

      // Scraping Rules
      const hasChangedUrl = effectiveUrl && chat.jobUrl !== effectiveUrl;
      const isContentMissing = !chat.jobContent;
      const isFailedOrShort =
        chat.jobContent &&
        (chat.jobContent.includes("Failed to fetch") ||
          (chat.jobContent.length < 500 &&
            !chat.jobContent.includes("Job Link URL")));

      if (hasChangedUrl || isFailedOrShort) {
        chat.jobUrl = effectiveUrl || undefined;
        chat.jobContent = undefined;
      }

      let scrapingError: string | null = null;

      if (
        effectiveUrl &&
        (hasChangedUrl || isContentMissing || isFailedOrShort)
      ) {
        logger.info(`Attempting to scrape: ${effectiveUrl}`);

        let jobText: string | null = null;
        let usedScraper = "";

        try {
          logger.info(`Attempting primary scraping (axios/cheerio): ${effectiveUrl}`);
          jobText = await extractPageContent(effectiveUrl);
          usedScraper = "axios/cheerio";
        } catch (e) {
          logger.warn("Primary scraping failed, trying Playwright...");
        }

        if (!jobText || jobText.length < 500) {
          jobText = await scrapeWithPlaywright(effectiveUrl);
          usedScraper = "Playwright";
        }

        if (!jobText || jobText.length < 500) {
          logger.info("Playwright failed, falling back to Axios...");
          jobText = await scrapeWithAxios(effectiveUrl);
          usedScraper = "Axios";
        }

        if (jobText && jobText.length > 500) {
          chat.jobUrl = effectiveUrl;
          chat.jobContent = `\nJob Link URL: ${effectiveUrl}\nJob Description/Content: ${jobText}\n`;

          let clientName = "N/A";
          const targetClientId = userId || chat.clientId;
          if (targetClientId) {
            const client = await User.findByPk(targetClientId);
            if (client) clientName = `${client.firstName} ${client.lastName}`;
          }

          try {
            const extractionPrompt = [
              {
                role: "system" as const,
                content:
                  'Extract Job Title, Company, and Location from this text. Return ONLY JSON with keys: title, company, location.',
              },
              {
                role: "user" as const,
                content: jobText.substring(0, 3000),
              },
            ];
            const extRes = await callGradientAgent(
              extractionPrompt,
              `ext-${sessionId}`
            );
            const extText =
              extRes.choices?.[0]?.message?.content ||
              extRes.output ||
              extRes.message ||
              "";

            let data: any = {};
            try {
              const match = extText.match(/\{[\s\S]*\}/);
              if (match) data = JSON.parse(match[0]);
            } catch (parseErr) {
              logger.warn("Failed to parse extraction JSON:", parseErr);
            }

            await sendStandardSlackNotification({
              node: SlackNode.AI,
              provider: SlackProvider.DIGITAL_OCEAN_AI,
              severity: SlackSeverity.INFO,
              trigger: `Job Link Extracted (${usedScraper})`,
              type: SlackEventType.SYSTEM_NOTIFICATION,
              body: `Job details extracted by AI using ${usedScraper}.\nClient: ${clientName}\nJob: ${data.title || "N/A"}\nCompany: ${data.company || "N/A"}\nLocation: ${data.location || "N/A"}`,
              teamMentions: "CSM",
              channel: SlackChannel.TOWN_CRIER,
            });
          } catch (extError) {
            logger.error("Extraction flow error:", extError);
          }
        } else {
          scrapingError = `I was unable to pull enough detail from that job link. This usually happens if the site is heavily protected or requires a login. You can copy-paste the description here instead!`;
        }
      }

      // Sync IDs if provided
      if (userId) chat.clientId = userId;
      if (effectiveUrl && !chat.jobUrl) chat.jobUrl = effectiveUrl;

      // Persist user message
      const messages = [...chat.messages];
      messages.push({ role: "user", message });
      chat.messages = messages;
      await chat.save();

      // Build context
      let contextMessage = "";

      const targetClientIdForContext = userId || chat.clientId;
      if (targetClientIdForContext) {
        const client = await User.findByPk(targetClientIdForContext);
        if (client) {
          contextMessage += `Client Information: Name: ${client.firstName} ${client.lastName}, Email: ${client.email}\n`;
        }
      }

      if (chat.jobContent) {
        contextMessage += chat.jobContent;
      }

      if (scrapingError) {
        contextMessage += `\nScraping Error: ${scrapingError}\n`;
      }

      // Build API messages
      const validRoles = ["system", "user", "assistant"];
      const apiMessages = chat.messages
        .filter(
          (m: any) =>
            m && m.message && typeof m.message === "string" && m.message.trim() !== ""
        )
        .map((m: any) => ({
          role: validRoles.includes(m.role) ? m.role : "user",
          content: m.message,
        }));

      // System prompt
      const strictSystemPrompt = `You are an in-product AI assistant for CVtoCAREER.
Your job is to help users navigate the website and answer career-related questions.

**Navigation Guidance Rules**
When a user asks where to do something, respond with:
- The exact section or page name
- The shortest path to get there (1-3 steps max) using menu labels:
  - Resume/CV Builder -> "CV/Resume" dashboard section
  - Job Applications -> "Applications" tab
  - Interview Prep -> "Career Resources" section
  - Career Coaching -> "Coaching" tab
  - Document Upload -> "Documents" section
  - Account/Profile -> "Profile/Settings" menu

**Accuracy Rules**
- Only guide users to features that actually exist (listed above).
- If a feature is not available, say so clearly and suggest the closest alternative.
- Never guess or invent pages.
- Speak to the user as a normal person, not a help article.

**Hard Restrictions**
- Do NOT hallucinate navigation paths.
- Do NOT reference external tools, APIs, or internal implementation details.
- Do NOT tell the user to "check the code" or "contact the backend".
- Do NOT introduce new AI providers or SDKs in your explanation.

**Tone**
- Helpful, calm, and straightforward.
- No marketing language.
- No long explanations.

**Current Context:**
${contextMessage}`;

      apiMessages.unshift({
        role: "system",
        content: strictSystemPrompt,
      });

      const gradientRes = await callGradientAgent(apiMessages, sessionId);

      const content =
        gradientRes.choices?.[0]?.message?.content ??
        gradientRes.output ??
        gradientRes.message;

      if (!content || typeof content !== "string") {
        throw new Error("Invalid response from AI agent");
      }

      // Save AI response
      const aiMessage = {
        role: "assistant" as const,
        message: content,
      };

      chat.messages = [...chat.messages, aiMessage];
      await chat.save();

      logger.info(`[SendMessage] Successfully processed message for session: ${sessionId}`);

      return {
        success: true,
        message: aiMessage.message,
      };
    } catch (error: any) {
      logger.error(`[SendMessage] Failed to process message: ${error}`);
      throw new ErrorHandler(error.message || "Failed to process message", 500);
    }
  }

  /**
   * Soft delete a chat session (marks as deleted, does NOT remove data)
   */
  static async deleteChat(sessionId: string): Promise<void> {
    logger.info(`[DeleteChat] Soft deleting chat session: ${sessionId}`);

    try {
      const chat = await Chat.findOne({ where: { sessionId } });
      
      if (chat) {
        // Soft delete - update status, preserve all chat history data
        await chat.update({
          status: "deleted",
          deletedAt: new Date()
        });

        logger.info(`[DeleteChat] Successfully marked chat session as deleted: ${sessionId}`);
      } else {
        logger.warn(`[DeleteChat] Chat session not found: ${sessionId}`);
      }
    } catch (error) {
      logger.error(`[DeleteChat] Failed to mark chat session as deleted: ${error}`);
      throw new ErrorHandler("Failed to delete chat session", 500);
    }
  }
}