import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import compression from "compression";
import helmet from "helmet";
import hpp from "hpp";
import path from "path";
import rateLimit from "express-rate-limit"; // Add this import
// import "./jobs";
import {
  COOKIE_SECRET,
  IAT_FRONTEND_URL,
  LOCAL_FRONTEND_URL,
  PROD_FRONTEND_URL,
  RAT_FRONTEND_URL,
  UAT_FRONTEND_URL,
} from "./config/env";
import cookieParser from "cookie-parser";
import authRouterV1 from "./routes/v1/auth.route";
import { getServiceLogger } from "./utils/createLogger";
import centralAppErrors from "./middlewares/centralAppErrors";
import responseFormatter from "./middlewares/responseFormatter";
import deployWebhookRouterV1 from "./routes/v1/deploy-webhook.route";
import adminRouterV1 from "./routes/v1/admin.route";
import userRouterV1 from "./routes/v1/user.route";
import uploadRouterV1 from "./routes/v1/upload.route";
import applicationRouterV1 from "./routes/v1/application.route";
import { dbMiddleware } from "./middlewares/dbReady";
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./config/swagger";
import contactRouterV1 from "./routes/v1/contact.route";
import featureRouterV1 from "./routes/v1/feature.route";
import locationRouterV1 from "./routes/v1/location.route";
import paypalRouterV1 from "./routes/v1/paypal.route";
import paypalWebhookRouterV1 from "./routes/v1/paypal-webhook.route";
import scheduleRouterV1 from "./routes/v1/schedule.route";
import clientAvailabilityRouterV1 from "./routes/v1/client-availability.route";
import interviewPrepRouterV1 from "./routes/v1/interview-prep.route";
import jobPreferenceRouterV1 from "./routes/v1/job-preference.route";
import documentRouterV1 from "./routes/v1/document.route";
import cvWorthRouterV1 from "./routes/v1/cv-worth.route";
import inboxRouterV1 from "./routes/v1/inbox.route";
import aiSupportRouterV1 from "./routes/v1/ai-support.route";
import customerSupportRouterV1 from "./routes/v1/customer-support.route";
import cvRevampRouterV1 from "./routes/v1/cv-revamp.route";
import routerInterviewPreperationV1 from "./routes/v1/interview-prep-new.route";
import profileRouterV1 from "./routes/v1/profile.route";
import userAccountRouterV1 from "./routes/v1/user-account.route";
import missingInfoRequestRouterV1 from "./routes/v1/missing-info-request.route";
import sampleResultsRouterV1 from "./routes/v1/sample-results.route";
import referralRouterV1 from "./routes/v1/referral-partner.route";

export const app = express();

const logger = getServiceLogger("app");

// Rate limiting configuration (exactly like the example from server.ts)
const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 60, // limit each IP to 60 requests per windowMs
  message: {
    status: 429,
    message: "Too many requests from this IP, please try again after 1 minute",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// / 1. Trust proxy (important for rate limiting & secure cookies if behind proxy/CDN)
app.set("trust proxy", 1);

//  Silence browser favicon requests (EARLY EXIT)
app.get("/favicon.ico", (_req, res) => res.sendStatus(204));

// 2. CORS – Allow requests from trusted origins
app.use(
  cors({
    origin: [
      LOCAL_FRONTEND_URL!,
      RAT_FRONTEND_URL!,
      UAT_FRONTEND_URL!,
      IAT_FRONTEND_URL!,
      PROD_FRONTEND_URL!,
    ],
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  }),
);

// 3. Basic body parsers (must come early so req.body is populated)
// Skip body parsing for multipart/form-data (file uploads) - let formidable handle it
app.use((req, res, next) => {
  const contentType = req.headers["content-type"] || "";
  if (contentType.includes("multipart/form-data")) {
    // Skip body parsing for multipart - let formidable handle it
    return next();
  }
  express.json({
    verify: (req: any, res, buf) => {
      req.rawBody = buf.toString(); // Save raw string for signature check
    },
    limit: "10mb",
  })(req, res, next);
});
// Skip urlencoded body parsing for multipart/form-data requests
app.use((req, res, next) => {
  const contentType = req.headers["content-type"] || "";
  if (contentType.includes("multipart/form-data")) {
    // Skip body parsing for multipart - let formidable handle it
    return next();
  }
  express.urlencoded({ extended: true, limit: "10mb" })(req, res, next);
});
app.use(cookieParser(COOKIE_SECRET));

// 4. Security: Prevent HTTP parameter pollution
app.use(hpp());

// 6. Set strict security HTTP headers manually (for fine control)
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-XSS-Protection", "1; mode=block");
  res.setHeader(
    "Strict-Transport-Security",
    "max-age=31536000; includeSubDomains",
  );
  next();
});

// 7. Security: Helmet + CSP
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
  }),
);

// 8. Rate limiting (early to stop abusive traffic) - Apply rate limiting to all API routes
app.use("/api", apiLimiter);

// 9. Compression (wrap the final response to reduce payload size)
app.use(compression());

// 10. Serve static files from public folder
app.use("/public", express.static(path.join(__dirname, "public")));

// 11. Format responses
app.use(responseFormatter);

app.get("/api", async (_, res: Response) => {
  res.status(200).send("Welcome to C2C CUSTOMER SERVER API");
});

// Testing endpoint
app.get("/api/health", (req: Request, res: Response, next: NextFunction) => {
  res.status(200).json({
    success: true,
    message: "API is healthy.",
    statusCode: 200,
  });
});

// ping db
app.get("/api/ping", async (req, res) => {
  logger.info("C2C Customer Server is alive");
  res.status(200).send("pong");
});

// Swagger API Documentation
app.use(
  "/api/docs",
  swaggerUi.serve,
  swaggerUi.setup(swaggerSpec, {
    explorer: true,
    customCss: ".swagger-ui .topbar { display: none }",
    customSiteTitle: "C2C Customer API Documentation",
  }),
);

// Swagger JSON endpoint for external tools
app.get("/api/docs.json", (_req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.send(swaggerSpec);
});

// 🟡 11.  DB readiness middleware here
app.use(dbMiddleware);

// 12. API Routes
app.use("/api/v1/auth", authRouterV1);
app.use("/api/v1/user-account", userAccountRouterV1); // Must be before /api/v1/user
app.use("/api/v1/user", userRouterV1);
app.use("/api/v1/contact", contactRouterV1);
app.use("/api/v1/features", featureRouterV1);
app.use("/api/v1/locations", locationRouterV1);
app.use("/api/v1/paypal", paypalRouterV1);
app.use("/api/v1/paypal/webhook", paypalWebhookRouterV1);
app.use("/api/v1/deployWebhook", deployWebhookRouterV1);
app.use("/api/v1/uploads", uploadRouterV1);
app.use("/api/v1/applications", applicationRouterV1);
app.use("/api/v1/schedules", scheduleRouterV1);
app.use("/api/v1/client-availability", clientAvailabilityRouterV1);
app.use("/api/v1/interview-prep", interviewPrepRouterV1);
app.use("/api/v1/job-preference", jobPreferenceRouterV1);
app.use("/api/v1/documents", documentRouterV1);
app.use("/api/v1/cv-worth", cvWorthRouterV1);
app.use("/api/v1/inbox", inboxRouterV1);
app.use("/api/v1/ai-support", aiSupportRouterV1);
app.use("/api/v1/support", customerSupportRouterV1);
app.use("/api/v1/cv-revamp", cvRevampRouterV1);
app.use("/api/v1/interview-preparation", routerInterviewPreperationV1);
app.use("/api/v1", profileRouterV1);
app.use("/api/v1/missing-info-requests", missingInfoRequestRouterV1);
app.use("/api/v1/sample-results", sampleResultsRouterV1);
app.use("/api/v1/referrals", referralRouterV1); // Referral endpoints

// Admin routes (cron health, queue health, audit logs)
app.use("/api/v1/admin", adminRouterV1);

// 13. Unknown route
app.all("*", (req, res, next) => {
  const error = new Error(`Route ${req.originalUrl} not found`) as any;
  error.statusCode = 400;
  next(error);
});

// 14. App Error Middleware
app.use(centralAppErrors);
