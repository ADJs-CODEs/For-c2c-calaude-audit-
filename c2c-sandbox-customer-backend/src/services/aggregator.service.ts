import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { Aggregator } from "../models/v1/aggregator.model";
import { User } from "../models/v1/user.model";
import { SlackService } from "./slack.service";
import { SlackChannel, SlackNode, SlackProvider, SlackSeverity, SlackEventType } from "../utils/enum";

const logger = getServiceLogger("aggregator-service");

/**
 * Aggregator Service - Handles all aggregator operations
 */
export class AggregatorService {
  /**
   * Get all aggregators for a user
   */
  static async getUserAggregators(userId: string): Promise<Aggregator[]> {
    logger.info(`[GetUserAggregators] Retrieving aggregators for user ${userId}`);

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

    return user.aggregators || [];
  }

  /**
   * Get single aggregator by ID
   */
  static async getAggregatorById(id: string, userId: string): Promise<Aggregator> {
    logger.info(`[GetAggregatorById] Retrieving aggregator ${id} for user ${userId}`);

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

    return aggregator;
  }

  /**
   * Create a new aggregator
   */
  static async createAggregator(userId: string, data: {
    name: string;
    picture?: any;
    isEnabled?: boolean;
  }): Promise<Aggregator> {
    logger.info(`[CreateAggregator] Creating aggregator for user ${userId}`);

    if (!data.name || typeof data.name !== 'string' || data.name.trim() === '') {
      throw new ErrorHandler("Aggregator name is required", 400);
    }

    const aggregator = await Aggregator.create({
      name: data.name.trim(),
      picture: data.picture || { url: '', alt: '' },
      isEnabled: data.isEnabled !== undefined ? data.isEnabled : true,
      userId
    });

    // Send Slack notification
    setImmediate(async () => {
      try {
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: "Aggregator created",
          type: SlackEventType.SYSTEM_NOTIFICATION,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          body: `User created a new aggregator.\nAggregator: ${aggregator.name}\nImmediate impact: New aggregator added to user profile.`,
        });
        logger.info(`[CreateAggregator] Slack notification sent for aggregator ${aggregator.id}`);
      } catch (error) {
        logger.error(`[CreateAggregator] Slack notification failed: ${error}`);
      }
    });

    return aggregator;
  }

  /**
   * Update an existing aggregator
   */
  static async updateAggregator(id: string, userId: string, data: {
    name?: string;
    picture?: any;
    isEnabled?: boolean;
  }): Promise<Aggregator> {
    logger.info(`[UpdateAggregator] Updating aggregator ${id} for user ${userId}`);

    const aggregator = await Aggregator.findOne({
      where: { id, userId }
    });

    if (!aggregator) {
      throw new ErrorHandler("Aggregator not found or access denied", 404);
    }

    // Update fields if provided
    if (data.name !== undefined) {
      aggregator.name = data.name.trim();
    }
    if (data.picture !== undefined) {
      aggregator.picture = data.picture;
    }
    if (data.isEnabled !== undefined) {
      aggregator.isEnabled = data.isEnabled;
    }

    await aggregator.save();

    // Send Slack notification
    setImmediate(async () => {
      try {
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: "Aggregator updated",
          type: SlackEventType.SYSTEM_NOTIFICATION,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          body: `User updated an aggregator.\nAggregator: ${aggregator.name}\nImmediate impact: Aggregator details updated.`,
        });
        logger.info(`[UpdateAggregator] Slack notification sent for aggregator ${aggregator.id}`);
      } catch (error) {
        logger.error(`[UpdateAggregator] Slack notification failed: ${error}`);
      }
    });

    return aggregator;
  }

  /**
   * Delete an aggregator
   */
  static async deleteAggregator(id: string, userId: string): Promise<void> {
    logger.info(`[DeleteAggregator] Deleting aggregator ${id} for user ${userId}`);

    const aggregator = await Aggregator.findOne({
      where: { id, userId }
    });

    if (!aggregator) {
      throw new ErrorHandler("Aggregator not found or access denied", 404);
    }

    await aggregator.destroy();

    // Send Slack notification
    setImmediate(async () => {
      try {
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: "Aggregator deleted",
          type: SlackEventType.SYSTEM_NOTIFICATION,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          body: `User deleted an aggregator.\nAggregator: ${aggregator.name}\nImmediate impact: Aggregator removed from user profile.`,
        });
        logger.info(`[DeleteAggregator] Slack notification sent for aggregator ${aggregator.id}`);
      } catch (error) {
        logger.error(`[DeleteAggregator] Slack notification failed: ${error}`);
      }
    });
  }

  /**
   * Update aggregator status (enable/disable)
   */
  static async updateAggregatorStatus(id: string, userId: string, isEnabled: boolean): Promise<Aggregator> {
    logger.info(`[UpdateAggregatorStatus] Updating status for aggregator ${id} for user ${userId}`);

    const aggregator = await Aggregator.findOne({
      where: { id, userId }
    });

    if (!aggregator) {
      throw new ErrorHandler("Aggregator not found or access denied", 404);
    }

    aggregator.isEnabled = isEnabled;
    await aggregator.save();

    // Send Slack notification
    setImmediate(async () => {
      try {
        await SlackService.notify({
          node: SlackNode.MESSAGING,
          provider: SlackProvider.SYSTEM,
          severity: SlackSeverity.INFO,
          trigger: `Aggregator ${isEnabled ? 'enabled' : 'disabled'}`,
          type: SlackEventType.SYSTEM_NOTIFICATION,
          channel: SlackChannel.TOWN_CRIER,
          teamMentions: "CSM",
          body: `User ${isEnabled ? 'enabled' : 'disabled'} an aggregator.\nAggregator: ${aggregator.name}\nImmediate impact: Aggregator ${isEnabled ? 'enabled' : 'disabled'} in user profile.`,
        });
        logger.info(`[UpdateAggregatorStatus] Slack notification sent for aggregator ${aggregator.id}`);
      } catch (error) {
        logger.error(`[UpdateAggregatorStatus] Slack notification failed: ${error}`);
      }
    });

    return aggregator;
  }
}