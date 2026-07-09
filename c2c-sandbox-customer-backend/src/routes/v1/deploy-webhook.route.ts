import { Router } from "express";
import { handleGithubWebhook } from "../../controllers/v1/deploy-webhook.controller";

const deployWebhookRouterV1 = Router();

/**
 * @openapi
 * /v1/deployWebhook/deploy:
 *   post:
 *     tags:
 *       - Webhooks
 *     summary: GitHub deployment webhook
 *     description: |
 *       Handles GitHub webhook events for automated deployments.
 *       
 *       **Security:** This endpoint validates the GitHub signature to ensure requests are from GitHub.
 *       
 *       **Supported Events:** Push events
 *       
 *       The webhook triggers deployment notifications and sends email alerts about deployment status.
 *     operationId: handleGithubWebhook
 *     parameters:
 *       - name: X-Hub-Signature-256
 *         in: header
 *         required: true
 *         description: GitHub webhook signature for request validation
 *         schema:
 *           type: string
 *           example: "sha256=abc123def456..."
 *       - name: X-GitHub-Event
 *         in: header
 *         required: false
 *         description: Type of GitHub event
 *         schema:
 *           type: string
 *           example: "push"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               repository:
 *                 type: object
 *                 properties:
 *                   name:
 *                     type: string
 *                     description: Repository name
 *                     example: "c2c-customer-backend"
 *                   homepage:
 *                     type: string
 *                     description: Repository homepage URL
 *                     example: "https://c2c.example.com"
 *                   html_url:
 *                     type: string
 *                     description: Repository GitHub URL
 *                     example: "https://github.com/org/c2c-customer-backend"
 *               ref:
 *                 type: string
 *                 description: Git reference (branch)
 *                 example: "refs/heads/main"
 *               pusher:
 *                 type: object
 *                 properties:
 *                   name:
 *                     type: string
 *                     description: Pusher username
 *                     example: "developer-username"
 *                   email:
 *                     type: string
 *                     description: Pusher email
 *                     example: "developer@example.com"
 *               after:
 *                 type: string
 *                 description: New commit SHA
 *                 example: "abc123def456789"
 *               head_commit:
 *                 type: object
 *                 properties:
 *                   message:
 *                     type: string
 *                     description: Commit message
 *                     example: "feat: add new feature"
 *           example:
 *             repository:
 *               name: "c2c-customer-backend"
 *               homepage: "https://c2c.example.com"
 *               html_url: "https://github.com/org/c2c-customer-backend"
 *             ref: "refs/heads/main"
 *             pusher:
 *               name: "developer-username"
 *               email: "developer@example.com"
 *             after: "abc123def456789"
 *             head_commit:
 *               message: "feat: add new feature"
 *     responses:
 *       '200':
 *         description: Webhook processed successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SuccessResponse'
 *             examples:
 *               deployment_success:
 *                 summary: Successful deployment
 *                 value:
 *                   success: true
 *                   message: "Deployment Success for c2c-customer-backend on main environment."
 *                   statusCode: 200
 *                   data: "Deployment Success for c2c-customer-backend on main environment."
 *               no_action:
 *                 summary: Webhook received but no action required
 *                 value:
 *                   success: true
 *                   message: "Webhook received, but no action required."
 *                   statusCode: 200
 *                   data: "Webhook received, but no action required."
 *       '400':
 *         description: Bad request - Invalid signature or payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             example:
 *               success: false
 *               message: "Invalid signature"
 *               statusCode: 400
 */
deployWebhookRouterV1.post("/deploy", handleGithubWebhook);

export default deployWebhookRouterV1;