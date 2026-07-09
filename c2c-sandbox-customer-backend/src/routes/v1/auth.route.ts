import { Router } from "express";
import {
  emailVerification,
  loginUser,
  logoutUser,
  registerUser,
  resendOTP,
  validateSession,
} from "../../controllers/v1/authentication.controller";
import { checkBlacklistedTokens } from "../../middlewares/checkBlacklistedToken";
import { isUserAuthenticated } from "../../middlewares/auth";
import {
  otpSendLimiter,
  registerLimiter,
  verifyOtpLimiter,
} from "../../middlewares/rateLimiter";
import {
  sanitizeRequestBody,
  validateNoMaliciousPatterns,
} from "../../middlewares/sanitizeInput";

const authRouterV1 = Router();

authRouterV1.use(sanitizeRequestBody);

/**
 * @openapi
 * /v1/auth/register:
 *   post:
 *     tags:
 *       - Authentication
 *     summary: Register a new user
 *     description: |
 *       Creates a new user account and sends an OTP to the user's email for verification.
 *
 *       **Accepted Roles:** guest, partner, test
 *
 *       **Password Requirements:**
 *       - Minimum 8 characters
 *       - At least one uppercase letter
 *       - At least one lowercase letter
 *       - At least one number
 *       - At least one special character
 *     operationId: registerUser
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RegisterRequest'
 *           example:
 *             firstName: John
 *             lastName: Doe
 *             email: john.doe@example.com
 *             password: SecurePass123!
 *             confirmPassword: SecurePass123!
 *             role: guest
 *             gender: Male
 *             voiceNumber: "+1234567890"
 *             whatsappNumber: "+1234567890"
 *             country: Nigeria
 *             currentCityOfResidence: Lagos
 *             agreeToTerms: true
 *     responses:
 *       '201':
 *         description: User registered successfully. OTP sent to email.
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         token:
 *                           type: string
 *                           description: Session token for OTP verification
 *                         email:
 *                           type: string
 *                           format: email
 *             example:
 *               success: true
 *               message: "User registered successfully. Please verify your email."
 *               statusCode: 201
 *               data:
 *                 token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *                 email: "john.doe@example.com"
 *       '400':
 *         description: Bad request - Invalid input data
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       '409':
 *         description: Conflict - Email already exists
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
authRouterV1.post(
  "/register",
  registerLimiter,
  validateNoMaliciousPatterns,
  registerUser,
);

/**
 * @openapi
 * /v1/auth/verify-otp:
 *   post:
 *     tags:
 *       - Authentication
 *     summary: Verify email with OTP
 *     description: |
 *       Verifies the user's email address using the OTP sent during registration.
 *
 *       **For Web:** The session token is automatically retrieved from cookies.
 *
 *       **For Mobile:** Provide the `sessionId` in the request body.
 *     operationId: verifyOTP
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/OTPVerificationRequest'
 *           example:
 *             otp: "123456"
 *             sessionId: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *     responses:
 *       '200':
 *         description: Email verified successfully
 *         headers:
 *           Set-Cookie:
 *             description: HTTP-only cookie containing access token
 *             schema:
 *               type: string
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         user:
 *                           $ref: '#/components/schemas/User'
 *                         accessToken:
 *                           type: string
 *                           description: JWT access token for API authentication
 *             example:
 *               success: true
 *               message: "Account Verification Successful!"
 *               statusCode: 200
 *               data:
 *                 user:
 *                   id: "user-string-123"
 *                   email: "john.doe@example.com"
 *                   firstName: "John"
 *                   lastName: "Doe"
 *                   role: "guest"
 *                   isEmailVerified: true
 *                 accessToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *       '400':
 *         description: Bad request - Invalid or expired OTP
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
authRouterV1.post("/verify-otp", verifyOtpLimiter, emailVerification);

/**
 * @openapi
 * /v1/auth/resend-otp:
 *   post:
 *     tags:
 *       - Authentication
 *     summary: Resend OTP
 *     description: |
 *       Sends a new OTP to the user's email address.
 *
 *       **OTP Types:**
 *       - `verification` - For email verification during registration
 *       - `reset_password` - For password reset process
 *       - `login` - For login verification
 *     operationId: resendOTP
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ResendOTPRequest'
 *           example:
 *             email: "john.doe@example.com"
 *             type: "verification"
 *             sessionId: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *     responses:
 *       '200':
 *         description: New OTP sent successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         token:
 *                           type: string
 *                           description: New session token
 *                         email:
 *                           type: string
 *                           format: email
 *             example:
 *               success: true
 *               message: "A new One Time Password (OTP) has been sent to your email address."
 *               statusCode: 200
 *               data:
 *                 token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *                 email: "john.doe@example.com"
 *       '400':
 *         description: Bad request
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
authRouterV1.post("/resend-otp", otpSendLimiter, resendOTP);

/**
 * @openapi
 * /v1/auth/login:
 *   post:
 *     tags:
 *       - Authentication
 *     summary: User login
 *     description: |
 *       Authenticates a user with email and password.
 *
 *       If the user's email is not verified, a verification token will be returned and an OTP will be sent.
 *     operationId: loginUser
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoginRequest'
 *           example:
 *             email: "john.doe@example.com"
 *             password: "SecurePass123!"
 *     responses:
 *       '200':
 *         description: Login successful
 *         headers:
 *           Set-Cookie:
 *             description: HTTP-only cookie containing access token
 *             schema:
 *               type: string
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         user:
 *                           $ref: '#/components/schemas/User'
 *                         accessToken:
 *                           type: string
 *                           description: JWT access token
 *                         verificationToken:
 *                           type: string
 *                           description: Present if email needs verification
 *             examples:
 *               login_success:
 *                 summary: Successful login
 *                 value:
 *                   success: true
 *                   message: "Welcome Back John"
 *                   statusCode: 200
 *                   data:
 *                     user:
 *                       id: "user-string-123"
 *                       email: "john.doe@example.com"
 *                       firstName: "John"
 *                       lastName: "Doe"
 *                       role: "guest"
 *                       isEmailVerified: true
 *                     accessToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *               needs_verification:
 *                 summary: Email verification required
 *                 value:
 *                   success: true
 *                   message: "Welcome Back John"
 *                   statusCode: 200
 *                   data:
 *                     user:
 *                       id: "user-string-123"
 *                       email: "john.doe@example.com"
 *                       firstName: "John"
 *                       lastName: "Doe"
 *                       isEmailVerified: false
 *                     verificationToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *       '400':
 *         description: Bad request - Invalid credentials
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
authRouterV1.post("/login", loginUser);

/**
 * @openapi
 * /v1/auth/validate:
 *   get:
 *     tags:
 *       - Authentication
 *     summary: Validate session
 *     description: |
 *       Validates the current user session.
 *
 *       **For Web:** Token is retrieved from HTTP-only cookie.
 *
 *       **For Mobile:** Token should be provided in Authorization header as Bearer token.
 *     operationId: validateSession
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       '200':
 *         description: Session validation result
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SessionValidationResponse'
 *             examples:
 *               valid_session:
 *                 summary: Valid session
 *                 value:
 *                   success: true
 *                   message: "Session is valid"
 *                   statusCode: 200
 *                   data:
 *                     valid: true
 *                     noToken: false
 *                     id: "user-string-123"
 *                     role: "guest"
 *                     onboardingComplete: false
 *               invalid_session:
 *                 summary: Invalid or expired session
 *                 value:
 *                   success: true
 *                   message: "Invalid or expired session"
 *                   statusCode: 200
 *                   data:
 *                     valid: false
 *                     noToken: true
 */
authRouterV1.get("/validate", validateSession);

/**
 * @openapi
 * /v1/auth/logout:
 *   post:
 *     tags:
 *       - Authentication
 *     summary: User logout
 *     description: |
 *       Logs out the current user by:
 *       - Blacklisting the access token
 *       - Clearing authentication cookies
 *       - Clearing cached user data
 *     operationId: logoutUser
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       '200':
 *         description: Logout successful
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SuccessResponse'
 *             example:
 *               success: true
 *               message: "You have signed out successfully"
 *               statusCode: 200
 *               data: null
 *       '401':
 *         description: Unauthorized - No valid token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
authRouterV1.post(
  "/logout",
  checkBlacklistedTokens,
  isUserAuthenticated,
  logoutUser,
);

export default authRouterV1;
