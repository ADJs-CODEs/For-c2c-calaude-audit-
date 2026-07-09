import { Request, Response } from "express";
import catchAsyncError from "../../utils/catchAsyncError";
import { getServiceLogger } from "../../utils/createLogger";
import ErrorHandler from "../../utils/errorHandler";
import ApiResponse from "../../utils/apiResponse";
import { Aggregator } from "../../models/v1/aggregator.model";
import { User } from "../../models/v1/user.model";

const logger = getServiceLogger("aggregator-controller");

/**
 * Get all aggregators for the authenticated user
 * @route GET /api/v1/user/aggregators
 */
export const getUserAggregators = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    // Find the user and their aggregators
    const user = await User.findByPk(userId, {
      include: [{
        model: Aggregator,
        as: 'aggregators',
        where: { isEnabled: true }
      }]
    });

    if (!user) {
      throw new ErrorHandler("User not found", 404);
    }

    const aggregators = user.aggregators || [];

    res.status(200).json(ApiResponse.success({
      data: { aggregators, count: aggregators.length }
    }));
    logger.info(`[GetUserAggregators] Retrieved ${aggregators.length} aggregators for user ${userId}`);
  }
);

/**
 * Get single aggregator by ID
 * @route GET /api/v1/user/aggregators/:id
 */
export const getAggregatorById = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Aggregator ID is required", 400);
    }

    // Find the aggregator with user ownership check
    const aggregator = await Aggregator.findOne({
      where: { id, userId },
      include: [{
        model: User,
        as: 'user',
        attributes: ['id', 'email', 'firstName', 'lastName']
      }]
    });

    if (!aggregator) {
      throw new ErrorHandler("Aggregator not found or access denied", 404);
    }

    res.status(200).json(ApiResponse.success({ data: { aggregator } }));
    logger.info(`[GetAggregatorById] Retrieved aggregator ${id} for user ${userId}`);
  }
);

/**
 * Create a new aggregator
 * @route POST /api/v1/user/aggregators
 */
export const createAggregator = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { name, picture, isEnabled = true } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!name || typeof name !== 'string' || name.trim() === '') {
      throw new ErrorHandler("Aggregator name is required", 400);
    }

    // Create the aggregator
    const aggregator = await Aggregator.create({
      name: name.trim(),
      picture: picture || { url: '', alt: '' },
      isEnabled,
      userId
    });

    res.status(201).json(ApiResponse.success({
      message: "Aggregator created successfully",
      data: { aggregator }
    }));
    logger.info(`[CreateAggregator] User ${userId} created aggregator ${aggregator.id}`);
  }
);

/**
 * Update an existing aggregator
 * @route PUT /api/v1/user/aggregators/:id
 */
export const updateAggregator = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;
    const { name, picture, isEnabled } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Aggregator ID is required", 400);
    }

    // Find and update the aggregator with ownership check
    const aggregator = await Aggregator.findOne({
      where: { id, userId }
    });

    if (!aggregator) {
      throw new ErrorHandler("Aggregator not found or access denied", 404);
    }

    // Update fields if provided
    if (name !== undefined) {
      aggregator.name = name.trim();
    }
    if (picture !== undefined) {
      aggregator.picture = picture;
    }
    if (isEnabled !== undefined) {
      aggregator.isEnabled = isEnabled;
    }

    await aggregator.save();

    res.status(200).json(ApiResponse.success({
      message: "Aggregator updated successfully",
      data: { aggregator }
    }));
    logger.info(`[UpdateAggregator] User ${userId} updated aggregator ${id}`);
  }
);

/**
 * Delete an aggregator
 * @route DELETE /api/v1/user/aggregators/:id
 */
export const deleteAggregator = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Aggregator ID is required", 400);
    }

    // Find and delete the aggregator with ownership check
    const aggregator = await Aggregator.findOne({
      where: { id, userId }
    });

    if (!aggregator) {
      throw new ErrorHandler("Aggregator not found or access denied", 404);
    }

    await aggregator.destroy();

    res.status(200).json(ApiResponse.success({
      message: "Aggregator deleted successfully"
    }));
    logger.info(`[DeleteAggregator] User ${userId} deleted aggregator ${id}`);
  }
);

/**
 * Update aggregator status (enable/disable)
 * @route PATCH /api/v1/user/aggregators/:id/status
 */
export const updateAggregatorStatus = catchAsyncError(
  async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const { id } = req.params;
    const { isEnabled } = req.body;

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!id) {
      throw new ErrorHandler("Aggregator ID is required", 400);
    }

    if (isEnabled === undefined) {
      throw new ErrorHandler("Status (isEnabled) is required", 400);
    }

    // Find and update the aggregator with ownership check
    const aggregator = await Aggregator.findOne({
      where: { id, userId }
    });

    if (!aggregator) {
      throw new ErrorHandler("Aggregator not found or access denied", 404);
    }

    aggregator.isEnabled = isEnabled;
    await aggregator.save();

    res.status(200).json(ApiResponse.success({
      message: `Aggregator ${isEnabled ? 'enabled' : 'disabled'} successfully`,
      data: { aggregator }
    }));
    logger.info(`[UpdateAggregatorStatus] User ${userId} ${isEnabled ? 'enabled' : 'disabled'} aggregator ${id}`);
  }
);