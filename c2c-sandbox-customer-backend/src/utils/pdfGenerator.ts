import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { format } from "date-fns";
import { v4 as uuidv4 } from "uuid";
import bucket from "../config/firebase";
import { join } from "path";
import { readFileSync } from "fs";
import fontkit from "@pdf-lib/fontkit";
import { getServiceLogger } from "./createLogger";

const logger = getServiceLogger("pdf-generator");

/**
 * Generates a PDF of terms and conditions, uploads it to Firebase Storage,
 * and returns the public URL.
 *
 * @param {string} clientName The name of the client to include in the PDF.
 * @returns {Promise<{fileUrl: string}>} An object containing the public URL of the uploaded PDF.
 * @throws {Error} If there's an issue with PDF generation, Firebase initialization, or upload.
 */
export async function generateAndUploadTermsPdf(
  clientName: string,
): Promise<{ fileUrl: string }> {
  if (!clientName) {
    throw new Error("Client name is required for PDF generation.");
  }

  try {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.registerFontkit(fontkit);
    let page = pdfDoc.addPage();

    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    // Load custom font with fallback to Helvetica if font file not found
    let font: any;
    const fontPath = join(process.cwd(), "public", "fonts", "NotoSans-Regular.ttf");
    try {
      const fontBytes = readFileSync(fontPath);
      font = await pdfDoc.embedFont(fontBytes);
    } catch (e) {
      logger.warn(`Custom font not found at ${fontPath}, falling back to Helvetica`);
      font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    }

    const fontSize = 10;
    const lineHeight = 14;
    const margin = 50;
    let yPosition = page.getHeight() - margin;

    // Helper function to write text, handling line breaks and page breaks
    const writeText = (
      text: string,
      x: number,
      y: number,
      font: any,
      size: number,
      color = rgb(0, 0, 0),
      maxLineHeight = lineHeight,
    ): number => {
      const maxWidth = page.getWidth() - 2 * margin;
      const textWidth = font.widthOfTextAtSize(text, size);

      if (textWidth <= maxWidth) {
        page.drawText(text, { x, y, font, size, color });
        return maxLineHeight;
      }

      const words = text.split(" ");
      let currentLine = "";
      let currentY = y;
      let linesUsed = 0;

      for (let i = 0; i < words.length; i++) {
        const testLine = currentLine === "" ? words[i] : `${currentLine} ${words[i]}`;
        const testWidth = font.widthOfTextAtSize(testLine, size);

        if (testWidth <= maxWidth) {
          currentLine = testLine;
        } else {
          page.drawText(currentLine, { x, y: currentY, font, size, color });
          currentY -= maxLineHeight;
          linesUsed++;
          currentLine = words[i];
          if (currentY < margin + maxLineHeight) {
            page = pdfDoc.addPage();
            currentY = page.getHeight() - margin;
          }
        }
      }
      if (currentLine !== "") {
        page.drawText(currentLine, { x, y: currentY, font, size, color });
        linesUsed++;
      }
      return linesUsed * maxLineHeight;
    };

    // --- Header Information ---
    const generatedTime = format(new Date(), "yyyy-MM-dd HH:mm:ss");

    yPosition -= 30;
    writeText("Terms and Conditions", margin, yPosition, boldFont, 24);
    yPosition -= 40;

    writeText(`Client Name: ${clientName}`, margin, yPosition, boldFont, fontSize + 2);
    yPosition -= lineHeight * 1.5;
    writeText(`Generated On: ${generatedTime}`, margin, yPosition, boldFont, fontSize + 2);
    yPosition -= 30;

    // --- Terms and Conditions Content ---
    const termsContent = [
      {
        title: "Acknowledgment",
        text: "By using CVtoCAREER's services, you acknowledge and agree to these terms and conditions before proceeding with onboarding.",
      },
      {
        title: "Scope of Service",
        text: "• The service is limited to jobs hosted on specific job aggregator platforms.\n• Job ads requiring redirection to external sites for full applications are excluded from this service due to data protection concerns.",
      },
      {
        title: "Limitations and Liability",
        text: "• CVtoCAREER does not guarantee any callbacks for interviews or job offers. As such, CVtoCAREER PTY LTD cannot be held liable if no response is received after applications are made.\n• Due to potential inaccuracies in job filtration, some jobs may be omitted from the application process. CVtoCAREER is not liable for any missed opportunities resulting from this.",
      },
      {
        title: "Refund Policy",
        text: "• Payments are non-refundable once job application automation has commenced.\n• Refunds, where applicable, will exclude the cost of:\n  • Performance Coaching Sessions.\n  • Resumé/CV Uplift services.\n  • GST, where the claim is made after the BAS reporting cycle.",
      },
      {
        title: "Additional Services",
        text: "Performance Coaching and Resumé/CV Uplift are offered as complementary services at the discretion of CVtoCAREER and are not part of the automated job application service.",
      },
      {
        title: "Data Privacy",
        text: "CVtoCAREER adheres to strict data protection requirements and does not request or store personal information that exceeds what is necessary for the job application process.",
      },
      {
        title: null,
        text: "By proceeding, you confirm that you have read, understood, and agreed to these terms and conditions.",
      },
      {
        title: "Changes",
        text: "We reserve the right, at our sole discretion, to modify or replace these Terms at any time. If a revision is material we will try to provide at least 30 days' notice prior to any new terms taking effect. What constitutes a material change will be determined at our sole discretion.",
      },
      {
        title: "Contact Us",
        text: "If you have any questions about these Terms, please contact us at https://cvtocareer.com/contactus.",
      },
      { title: null, text: "Disclaimer: Legal information is not legal advice." },
    ];

    for (const section of termsContent) {
      if (yPosition < margin + lineHeight * 5 && section.title !== null) {
        page = pdfDoc.addPage();
        yPosition = page.getHeight() - margin;
      }

      if (section.title) {
        yPosition -= lineHeight * 2;
        writeText(section.title, margin, yPosition, boldFont, fontSize + 2);
        yPosition -= lineHeight * 1.5;
      } else {
        yPosition -= lineHeight;
      }

      const textLines = section.text.split("\n");
      for (const line of textLines) {
        if (yPosition < margin + lineHeight) {
          page = pdfDoc.addPage();
          yPosition = page.getHeight() - margin;
        }

        const bulletCharacter = "•";
        const bulletIndent = 15;
        const textIndent = 30;

        if (line.trim().startsWith(bulletCharacter)) {
          page.drawText(bulletCharacter, {
            x: margin + bulletIndent,
            y: yPosition,
            font,
            size: fontSize,
            color: rgb(0, 0, 0),
          });
          const bulletContent = line.trim().substring(bulletCharacter.length).trimStart();

          const originalMaxWidth = page.getWidth() - 2 * margin;
          const adjustedMaxWidth = originalMaxWidth - textIndent;

          const words = bulletContent.split(" ");
          let currentBulletLine = "";
          let currentBulletY = yPosition;
          let bulletLinesUsed = 0;

          for (let i = 0; i < words.length; i++) {
            const testLine =
              currentBulletLine === "" ? words[i] : `${currentBulletLine} ${words[i]}`;
            const testWidth = font.widthOfTextAtSize(testLine, fontSize);

            if (testWidth <= adjustedMaxWidth) {
              currentBulletLine = testLine;
            } else {
              page.drawText(currentBulletLine, {
                x: margin + textIndent,
                y: currentBulletY,
                font,
                size: fontSize,
                color: rgb(0, 0, 0),
              });
              currentBulletY -= lineHeight;
              bulletLinesUsed++;
              currentBulletLine = words[i];
              if (currentBulletY < margin + lineHeight) {
                page = pdfDoc.addPage();
                currentBulletY = page.getHeight() - margin;
              }
            }
          }
          if (currentBulletLine !== "") {
            page.drawText(currentBulletLine, {
              x: margin + textIndent,
              y: currentBulletY,
              font,
              size: fontSize,
              color: rgb(0, 0, 0),
            });
            bulletLinesUsed++;
          }
          yPosition -= bulletLinesUsed * lineHeight;
        } else {
          const linesUsedHeight = writeText(line, margin, yPosition, font, fontSize);
          yPosition -= linesUsedHeight;
        }
      }
      yPosition -= lineHeight;
    }

    const pdfBytes = await pdfDoc.save();
    const pdfBuffer = Buffer.from(pdfBytes);

    // --- Upload PDF to Firebase Storage ---
    const uniqueFilename = `${uuidv4()}_terms_and_conditions_${clientName.replace(/\s/g, "_").toLowerCase()}.pdf`;
    const firebaseFilePath = `terms_and_conditions/${uniqueFilename}`;

    const fileUploadResult = await uploadBufferToFirebase(
      pdfBuffer,
      "application/pdf",
      firebaseFilePath,
    );

    return fileUploadResult;
  } catch (error) {
    logger.error("Error in generateAndUploadTermsPdf:", error);
    throw error;
  }
}

/**
 * Helper function to upload a Buffer to Firebase Storage.
 *
 * @param {Buffer} buffer The buffer content of the file.
 * @param {string} mimeType The MIME type of the file.
 * @param {string} destinationPath The full path including filename in Firebase Storage.
 * @returns {Promise<{fileUrl: string}>} An object containing the public URL.
 * @throws {Error} If Firebase Storage bucket is not initialized or upload fails.
 */
async function uploadBufferToFirebase(
  buffer: Buffer,
  mimeType: string,
  destinationPath: string,
): Promise<{ fileUrl: string }> {
  if (!bucket) {
    throw new Error("Firebase Storage bucket is not initialized. Check firebase config.");
  }

  const fileRef = bucket.file(destinationPath);

  await fileRef.save(buffer, {
    metadata: {
      contentType: mimeType,
    },
    resumable: true,
  });

  const publicUrl = await fileRef.getSignedUrl({
    action: "read",
    expires: "01-01-2099",
  });

  logger.info(`PDF uploaded to Firebase: ${publicUrl[0]}`);
  return { fileUrl: publicUrl[0] };
}