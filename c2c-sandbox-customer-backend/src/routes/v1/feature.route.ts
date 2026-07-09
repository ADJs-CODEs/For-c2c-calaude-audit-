import { Router } from "express";
import {
  handleGetAllFeatures,
  handleGetFeatureById,
  handleGetFeaturesByTier,
} from "../../controllers/v1/feature.controller";

const featureRouterV1 = Router();

/**
 * @openapi
 * /v1/features:
 *   get:
 *     tags:
 *       - Features
 *     summary: Get all features
 *     description: |
 *       Retrieves all subscription features with optional filtering.
 *       
 *       Supports filtering by:
 *       - `isActive` - Filter by active status (true/false)
 *       - `tier` - Filter by subscription tier (Emerald, Coral, Free, Copper, Bronze, Silver, Gold, Platinum)
 *       - `locationId` - Filter by location ID
 *     operationId: getAllFeatures
 *     parameters:
 *       - name: isActive
 *         in: query
 *         required: false
 *         schema:
 *           type: boolean
 *         description: Filter by active status
 *       - name: tier
 *         in: query
 *         required: false
 *         schema:
 *           type: string
 *           enum: [Emerald, Coral, Free, Copper, Bronze, Silver, Gold, Platinum]
 *         description: Filter by subscription tier
 *       - name: locationId
 *         in: query
 *         required: false
 *         schema:
 *           type: string
 *         description: Filter by location ID
 *     responses:
 *       '200':
 *         description: Features retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/Feature'
 *       '500':
 *         description: Internal server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
featureRouterV1.get("/", handleGetAllFeatures);

/**
 * @openapi
 * /v1/features/tier/{tier}:
 *   get:
 *     tags:
 *       - Features
 *     summary: Get features by subscription tier
 *     description: |
 *       Retrieves all active features for a specific subscription tier.
 *     operationId: getFeaturesByTier
 *     parameters:
 *       - name: tier
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *           enum: [Emerald, Coral, Free, Copper, Bronze, Silver, Gold, Platinum]
 *         description: Subscription tier
 *     responses:
 *       '200':
 *         description: Features retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/Feature'
 *       '400':
 *         description: Invalid subscription tier
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       '500':
 *         description: Internal server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
featureRouterV1.get("/tier/:tier", handleGetFeaturesByTier);

/**
 * @openapi
 * /v1/features/{id}:
 *   get:
 *     tags:
 *       - Features
 *     summary: Get feature by ID
 *     description: |
 *       Retrieves a single feature by its unique identifier.
 *     operationId: getFeatureById
 *     parameters:
 *       - name: id
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *           format: string
 *         description: Feature ID
 *     responses:
 *       '200':
 *         description: Feature retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/Feature'
 *       '400':
 *         description: Feature ID is required
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       '404':
 *         description: Feature not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       '500':
 *         description: Internal server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
featureRouterV1.get("/:id", handleGetFeatureById);

export default featureRouterV1;