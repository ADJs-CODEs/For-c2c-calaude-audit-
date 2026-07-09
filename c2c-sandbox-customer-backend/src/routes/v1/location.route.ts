import { Router } from "express";
import { handleGetAllLocations } from "../../controllers/v1/location.controller";

const locationRouterV1 = Router();

/**
 * @openapi
 * /v1/locations:
 *   get:
 *     tags:
 *       - Locations
 *     summary: Get all locations
 *     description: Retrieve all available locations with currency information
 *     responses:
 *       200:
 *         description: Locations retrieved successfully
 */
locationRouterV1.get("/", handleGetAllLocations);

export default locationRouterV1;
