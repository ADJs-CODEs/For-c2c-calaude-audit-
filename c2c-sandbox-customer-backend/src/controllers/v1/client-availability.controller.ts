import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import {
  handleCreateClientAvailability,
  handleGetClientAvailabilityById,
  handleGetMyClientAvailabilities,
  handleUpdateClientAvailability,
  handleDeleteClientAvailability,
  handleGetAllClientAvailabilities,
  handleGetClientAvailabilitiesByClientId,
} from "../../services/client-availability.service";
import { IClientAvailabilityCreate, IClientAvailabilityUpdate } from "../../types/schedule.types";

const logger = getServiceLogger("client-availability-controller");

/**
 * Create client availability
 * POST /api/v1/client-availability
 */
export const createClientAvailability = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const host = req.headers.host || req.headers.origin || "localhost";
    const availabilityData: IClientAvailabilityCreate = req.body;

    const availability = await handleCreateClientAvailability(
      availabilityData,
      user.id,
      host,
    );

    res.apiSuccess(
      { availability },
      "Client availability created successfully",
      201,
    );

    logger.info(`Client availability created by client: ${user.id}`);
  },
);

/**
 * Get availability by ID
 * GET /api/v1/client-availability/:availabilityId
 */
export const getClientAvailabilityById = catchAsyncError(
  async (req: Request, res: Response) => {
    const { availabilityId } = req.params;

    const availability = await handleGetClientAvailabilityById(availabilityId);

    res.apiSuccess(
      { availability },
      "Availability retrieved successfully",
      200,
    );

    logger.info(`Availability retrieved: ${availabilityId}`);
  },
);

/**
 * Get all availabilities for the authenticated client
 * GET /api/v1/client-availability/my-availabilities
 */
export const getMyAvailabilities = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;

    const availabilities = await handleGetMyClientAvailabilities(user.id);

    res.apiSuccess(
      { availabilities, count: availabilities.length },
      "Availabilities retrieved successfully",
      200,
    );

    logger.info(`Retrieved ${availabilities.length} availabilities for client: ${user.id}`);
  },
);

/**
 * Update client availability
 * PATCH /api/v1/client-availability/:availabilityId
 */
export const updateClientAvailability = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const { availabilityId } = req.params;
    const host = req.headers.host || req.headers.origin || "localhost";
    const updateData: IClientAvailabilityUpdate = req.body;

    const availability = await handleUpdateClientAvailability(
      availabilityId,
      updateData,
      user.id,
      host,
    );

    res.apiSuccess(
      { availability },
      "Availability updated successfully",
      200,
    );

    logger.info(`Availability updated: ${availabilityId} by client: ${user.id}`);
  },
);

/**
 * Delete client availability
 * DELETE /api/v1/client-availability/:availabilityId
 */
export const deleteClientAvailability = catchAsyncError(
  async (req: Request, res: Response) => {
    const user = req.user;
    const { availabilityId } = req.params;
    const host = req.headers.host || req.headers.origin || "localhost";

    await handleDeleteClientAvailability(availabilityId, user.id, host);

    res.apiSuccess(
      null,
      "Availability deleted successfully",
      200,
    );

    logger.info(`Availability deleted: ${availabilityId} by client: ${user.id}`);
  },
);

/**
 * Get all client availabilities (Admin/Coach only)
 * GET /api/v1/client-availability/all
 */
export const getAllClientAvailabilities = catchAsyncError(
  async (req: Request, res: Response) => {
    const availabilities = await handleGetAllClientAvailabilities();

    res.apiSuccess(
      { availabilities, count: availabilities.length },
      "All client availabilities retrieved successfully",
      200,
    );

    logger.info(`Retrieved all ${availabilities.length} client availabilities`);
  },
);

/**
 * Get client availabilities by client ID (for coaches/admins)
 * GET /api/v1/client-availability/client/:clientId
 */
export const getClientAvailabilitiesByClientId = catchAsyncError(
  async (req: Request, res: Response) => {
    const { clientId } = req.params;

    const availabilities = await handleGetClientAvailabilitiesByClientId(clientId);

    res.apiSuccess(
      { availabilities, count: availabilities.length },
      "Client availabilities retrieved successfully",
      200,
    );

    logger.info(`Retrieved availabilities for client: ${clientId}`);
  },
);