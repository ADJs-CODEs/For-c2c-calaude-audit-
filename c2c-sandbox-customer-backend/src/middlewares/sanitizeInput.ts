// middlewares/sanitizeInput.ts
import { Request, Response, NextFunction } from "express";

// XSS and SQL Injection patterns - IMPROVED
const MALICIOUS_PATTERNS = [
  // XSS Patterns
  /<script/i,
  /javascript:/i,
  /onload=/i,
  /onerror=/i,
  /onclick=/i,
  /onmouseover=/i,
  /alert\(/i,
  /confirm\(/i,
  /prompt\(/i,
  /document\./i,
  /window\./i,
  /eval\(/i,
  /&lt;script/i,
  /&#x3C;script/i,
  /%3Cscript/i,
  /<img[^>]+onerror/i,
  /<svg[^>]+onload/i,

  // SQL Injection Patterns - More aggressive
  /(\%27)|(\')|(\-\-)|(\%23)|(#)/i, // Quotes and comments
  /(\%27)|(\')|(or|and)\s+\d+\s*=\s*\d+/i, // ' OR 1=1
  /(\%27)|(\')\s+or\s+\d+\s*=\s*\d+/i, // ' or 1=1
  /(\%27)|(\')\s+or\s+''\s*=\s*''/i, // ' or ''=''
  /(\%27)|(\')\s+or\s+'\d+'\s*=\s*'\d+/i, // ' or '1'='1
  /(\%27)|(\')\s+or\s+1\s*=\s*1/i, // ' or 1=1
  /(\%27)|(\')\s+or\s+true/i, // ' or true
  /(\%27)|(\')\s+or\s+false/i, // ' or false
  /(\%27)|(\')\s+--/i, // ' --
  /(\%27)|(\')\s*;.*--/i, // '; --
  /union\s+select/i, // UNION SELECT
  /drop\s+table/i, // DROP TABLE
  /delete\s+from/i, // DELETE FROM
  /insert\s+into/i, // INSERT INTO
  /update\s+.+\s+set/i, // UPDATE SET
  /select\s+.+\s+from/i, // SELECT FROM
  /exec\s+\(/i, // exec(
  /xp_cmdshell/i, // xp_cmdshell
  /into\s+outfile/i, // INTO OUTFILE
  /load_file\(/i, // LOAD_FILE
  /\b(0x[0-9a-fA-F]+)\b/i, // Hex encoding
  /\\x[0-9a-fA-F]{2}/i, // Hex escaping
];

const containsMaliciousPattern = (input: string): boolean => {
  if (!input) return false;

  // Check exact SQL injection patterns
  const sqlPatterns = [
    /'\s+or\s+'\d+'\s*=\s*'\d+/, // ' or '1'='1
    /'\s+or\s+1\s*=\s*1/, // ' or 1=1
    /'\s+or\s+true/, // ' or true
    /'\s+or\s+false/, // ' or false
    /'\s+--/, // ' --
    /'\s*;/, // ';
    /\s+or\s+'\d+'\s*=\s*'\d+/, // or '1'='1
    /^\s*'\s+or\s+/, // ' or
  ];

  for (const pattern of sqlPatterns) {
    if (pattern.test(input.toLowerCase())) {
      console.log(
        `SQL injection detected: "${input}" matched pattern: ${pattern}`,
      );
      return true;
    }
  }

  // Check other malicious patterns
  const lowerInput = input.toLowerCase();
  for (const pattern of MALICIOUS_PATTERNS) {
    if (pattern.test(lowerInput)) {
      console.log(`Malicious pattern detected: "${input}" matched: ${pattern}`);
      return true;
    }
  }

  return false;
};

export const sanitizeString = (input: string): string => {
  if (!input) return input;

  let sanitized = input;

  // Remove SQL injection patterns
  sanitized = sanitized.replace(/'/g, "''"); // Escape single quotes
  sanitized = sanitized.replace(/--/g, "");
  sanitized = sanitized.replace(/;.*$/g, "");
  sanitized = sanitized.replace(/\s+or\s+'\d+'\s*=\s*'\d+/gi, "");
  sanitized = sanitized.replace(/\s+or\s+1\s*=\s*1/gi, "");
  sanitized = sanitized.replace(/\s+or\s+true/gi, "");
  sanitized = sanitized.replace(/\s+or\s+false/gi, "");

  // Remove script tags
  sanitized = sanitized.replace(
    /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
    "",
  );

  // Remove javascript: protocol
  sanitized = sanitized.replace(/javascript:/gi, "");

  // Remove event handlers
  sanitized = sanitized.replace(/on\w+="[^"]*"/gi, "");
  sanitized = sanitized.replace(/on\w+='[^']*'/gi, "");

  return sanitized.trim();
};

// Middleware to sanitize request body
export const sanitizeRequestBody = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (req.body) {
    const body = req.body;

    const fieldsToSanitize = [
      "firstName",
      "lastName",
      "middleName",
      "email",
      "country",
      "currentCityOfResidence",
      "referrer",
      "city",
      "address",
      "name",
      "description",
    ];

    for (const field of fieldsToSanitize) {
      if (body[field] && typeof body[field] === "string") {
        const originalValue = body[field];
        body[field] = sanitizeString(body[field]);
        if (originalValue !== body[field]) {
          console.log(
            `Sanitized ${field}: "${originalValue}" -> "${body[field]}"`,
          );
        }
      }
    }

    // Special handling for email
    if (body.email) {
      body.email = body.email.toLowerCase().trim();
    }

    // Sanitize phone numbers
    if (body.voiceNumber && typeof body.voiceNumber === "string") {
      body.voiceNumber = body.voiceNumber.replace(/[^0-9+]/g, "");
    }
    if (body.whatsappNumber && typeof body.whatsappNumber === "string") {
      body.whatsappNumber = body.whatsappNumber.replace(/[^0-9+]/g, "");
    }
  }
  next();
};

// Middleware to validate for malicious patterns (returns 400 if found)
export const validateNoMaliciousPatterns = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (req.body) {
    const body = req.body;

    const fieldsToValidate = [
      { field: "firstName", name: "First name" },
      { field: "lastName", name: "Last name" },
      { field: "middleName", name: "Middle name" },
      { field: "country", name: "Country" },
      { field: "currentCityOfResidence", name: "City of residence" },
    ];

    for (const { field, name } of fieldsToValidate) {
      if (body[field] && typeof body[field] === "string") {
        if (containsMaliciousPattern(body[field])) {
          console.log(
            `Blocked registration: ${name} contains malicious pattern - Value: "${body[field]}"`,
          );
          res.status(400).json({
            success: false,
            message: `${name} contains invalid characters`,
            statusCode: 400,
          });
          return;
        }
      }
    }
  }
  next();
};
