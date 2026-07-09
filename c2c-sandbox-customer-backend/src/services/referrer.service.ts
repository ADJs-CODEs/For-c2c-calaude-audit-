import { Transaction, Op } from 'sequelize';
import { getQueue } from '../config/bullMQ';
import { EMAIL_QUEUE } from '../jobs/background/emailWorker';
import { CustomerService } from '../models/v1/customer-service.model';
import { Partner } from '../models/v1/partner.model';
import { Referrer } from '../models/v1/referrer.model';
import {
  ReferrerStatus,
  RevenueStatus,
  SlackChannel,
  SlackEventType,
  SlackNode,
  SlackProvider,
  SlackSeverity,
} from '../utils/enum';
import { SalesConsultant } from '../models/v1/sales-consultant.model';
import { User } from '../models/v1/user.model';
import { getServiceLogger } from '../utils/createLogger';
import { Length } from '../utils/enum';
import ErrorHandler from '../utils/errorHandler';
import {
  generateReferralCode,
  getFrontendUrl,
  getFullName,
  updateReferrerStats,
} from '../utils/helpers';
import { getEnvironmentFromHost } from '../utils/slack-helpers';
import { getSequelize } from '../utils/sequelize';
import { SlackService } from './slack.service';
import {
  IReferralSummary,
  IReferralWithUser,
  IClaimReferralRequest,
  IClaimReferralResponse,
  ISendReferralEmailRequest,
  ISendReferralEmailResponse,
  IBulkReferralItem,
  IBulkUploadReferralResponse,
} from '../types/referrer.types';

const logger = getServiceLogger('referrer-service');

// Extracted referrer logic - all emails fire and forget
export async function handleReferrerLogic(
  refType: string,
  refEmail: string,
  firstName: string,
  lastName: string,
  middleName: string | undefined
) {
  const payload = { firstName, lastName, middleName };
  const refName = getFullName(payload);

  try {
    switch (refType) {
      case 'partner': {
        const partner = await Partner.findOne({
          where: { isAccredited: true },
          include: [
            {
              model: User,
              where: { email: refEmail },
              attributes: ['firstName', 'lastName', 'email'],
            },
          ],
        });

        if (partner?.user) {
          await updateReferrerStats(partner);

          // email background job
          await getQueue(EMAIL_QUEUE).add('newRef', {
            type: 'newRef',
            user: {
              name: partner.user.firstName,
              email: partner.user.email,
            },
            refName,
            frontendUrl: getFrontendUrl(),
          });

          logger.info(
            `New Referral email job queued for partner: ${partner.user.email}`
          );
        }
        break;
      }

      case 'sales': {
        const sales = await SalesConsultant.findOne({
          where: { isAccredited: true },
          include: [
            {
              model: User,
              where: { email: refEmail },
              attributes: ['firstName', 'lastName', 'email'],
            },
          ],
        });

        if (sales?.user) {
          await updateReferrerStats(sales);

          // email background job
          await getQueue(EMAIL_QUEUE).add('newRef', {
            type: 'newRef',
            user: {
              name: sales.user.firstName,
              email: sales.user.email,
            },
            refName,
            frontendUrl: getFrontendUrl(),
          });

          logger.info(
            `New Referral email job queued for sales: ${sales.user.email}`
          );
        }
        break;
      }

      case 'cse': {
        const cse = await CustomerService.findOne({
          where: { isAccredited: true },
          include: [
            {
              model: User,
              where: { email: refEmail },
              attributes: ['firstName', 'lastName', 'email'],
            },
          ],
        });

        if (cse?.user) {
          await updateReferrerStats(cse);

          // email background job
          await getQueue(EMAIL_QUEUE).add('newRef', {
            type: 'newRef',
            user: {
              name: cse.user.firstName,
              email: cse.user.email,
            },
            refName,
            frontendUrl: getFrontendUrl(),
          });

          logger.info(
            `New Referral email job queued for customer service: ${cse.user.email}`
          );
        }
        break;
      }

      case 'user': {
        const referrerUser = await User.findOne({
          where: { email: refEmail },
        });

        if (referrerUser) {
          let promoCount = referrerUser.numberOfFreePromoCount || 0;

          if (promoCount < referrerUser.numberOfFreePromo) {
            promoCount += 1;
            await referrerUser.update({ numberOfFreePromoCount: promoCount });
          } else {
            await referrerUser.update({
              promotionalCount: 0,
              numberOfFreePromoCount: 0,
              allowFreeBeforeReferal: false,
            });
          }

          // email background job
          await getQueue(EMAIL_QUEUE).add('newRef', {
            type: 'newRef',
            user: {
              name: referrerUser.firstName,
              email: referrerUser.email,
            },
            refName,
            frontendUrl: getFrontendUrl(),
          });

          logger.info(
            `New Referral email job queued for referrerUser: ${referrerUser.email}`
          );
        }
        break;
      }
    }
  } catch (error) {
    logger.error(`Error handling ${refType} referrer:`, error);
  }
}

export async function createAccreditedUserProfile(user: User) {
  const sequelize = getSequelize();

  // Deconstruct the user object
  const { id: userId, role } = user;

  switch (role) {
    case 'partner': {
      const transaction: Transaction = await sequelize.transaction();

      try {
        const payload = {
          userId: userId, // Changed from 'user' to 'userId'
          isAccredited: true,
          referralCode: await generateReferralCode(Length.REFERRAL_CODE),
        };

        const newPartner = await Partner.create(payload, { transaction });

        if (!newPartner) {
          // Rollback and clean up
          await transaction.rollback();

          // Delete the user using Sequelize
          await User.destroy({ where: { id: userId } });

          throw new ErrorHandler(
            'Partner account could not be created. Try again!',
            400
          );
        }

        // Commit if successful
        await transaction.commit();
      } catch (error) {
        await transaction.rollback();
        throw error;
      }

      break;
    }
  }
}

/**
 * Get referral summary for a user
 * Returns total referrals, successful referrals, earnings, and referral link
 */
export const handleGetReferralSummary = async (
  userId: string
): Promise<IReferralSummary> => {
  // Find user with partner info
  const user = await User.findByPk(userId, {
    include: [
      {
        model: Partner,
        as: 'partner',
      },
    ],
  });

  if (!user) {
    throw new ErrorHandler('User not found', 404);
  }

  // Get total referrals for this user
  const totalReferrals = await Referrer.count({
    where: { referrer: user.email },
  });

  // Get successful referrals (approved status)
  const successfulReferrals = await Referrer.count({
    where: {
      referrer: user.email,
      status: ReferrerStatus.APPROVED,
    },
  });

  // Calculate total earnings (you can customize this logic based on your business rules)
  // Example: $50 per successful referral
  const earningsPerReferral = 50;
  const totalEarnings = successfulReferrals * earningsPerReferral;

  // Generate referral link
  let referralLink = '';
  const frontendUrl = process.env.LOCAL_FRONTEND_URL;

  if (user.partner?.referralCode) {
    // Partners use their referral code
    referralLink = `${frontendUrl}/register?ref=${user.partner.referralCode}`;
  } else {
    // Regular users use their email as referrer
    referralLink = `${frontendUrl}/register?ref=${user.email}-client`;
  }

  return {
    totalReferrals,
    successfulReferrals,
    totalEarnings,
    referralLink,
  };
};

/**
 * Get all referrals made by a user
 * Returns list of users who registered using the authenticated user's referral
 */
export const handleGetUserReferrals = async (
  userId: string
): Promise<IReferralWithUser[]> => {
  // Find user
  const user = await User.findByPk(userId);

  if (!user) {
    throw new ErrorHandler('User not found', 404);
  }

  // Get all referrals where this user is the referrer
  const referrals = await Referrer.findAll({
    where: { referrer: user.email.toLowerCase() },
    include: [
      {
        model: User,
        as: 'user',
        attributes: ['id', 'firstName', 'lastName', 'email', 'profilePicture'],
        required: false,
      },
    ],
    order: [['createdAt', 'DESC']],
  });

  // Format the response — for PENDING records (userId = null), fall back to referredEmail
  const formattedReferrals: IReferralWithUser[] = referrals.map((referral) => ({
    id: referral.id,
    status: referral.status,
    referralStatus: referral.referralStatus,
    referrer: referral.referrer,
    referredEmail: referral.referredEmail,
    createdAt: referral.createdAt,
    updatedAt: referral.updatedAt,
    user: {
      id: referral.user?.id || '',
      firstName: referral.user?.firstName || '',
      lastName: referral.user?.lastName || '',
      email: referral.user?.email || referral.referredEmail || '',
      profilePicture: referral.user?.profilePicture || null,
    },
  }));

  logger.info(
    `Retrieved ${formattedReferrals.length} referrals for user: ${userId}`
  );

  return formattedReferrals;
};

/**
 * Claim a referral - validate if the authenticated user was invited by the provided details
 */
export const handleClaimReferral = async (
  userId: string,
  claimData: IClaimReferralRequest,
  host: string
): Promise<IClaimReferralResponse> => {
  // Find the authenticated user
  const user = await User.findByPk(userId);

  if (!user) {
    throw new ErrorHandler('User not found', 404);
  }

  // Build case-insensitive search conditions — only add phone if actually provided
  const searchConditions: any[] = [
    { email: { [Op.iLike]: claimData.email.trim() } },
  ];
  if (claimData.phoneNumber?.trim()) {
    searchConditions.push({ phoneNumber: claimData.phoneNumber.trim() });
  }

  // Find the referred person by email or phone number
  const referrer = await User.findOne({
    where: { [Op.or]: searchConditions },
    include: [{ model: Partner, as: 'partner' }],
  });

  if (!referrer) {
    throw new ErrorHandler(
      'No user found with the provided email or phone number',
      404
    );
  }

  // Check if the authenticated user was actually referred by this referrer
  const existingReferral = await Referrer.findOne({
    where: {
      userId: referrer.id,
      referrer: { [Op.iLike]: user.email.trim() },
    },
    include: [
      {
        model: User,
        as: 'user',
        attributes: [
          'id',
          'hasActiveSubscription',
          'email',
          'firstName',
          'lastName',
        ],
      },
    ],
  });

  logger.info(`Existing Referrals: ${existingReferral}`);

  if (!existingReferral) {
    throw new ErrorHandler(
      'Invalid referral claim: this user is not your referrer.',
      400
    );
  }

  // Check if the referred user has an active subscription
  console.log(existingReferral);
  const referredUser = (existingReferral as any).user;
  if (!referredUser || !referredUser.hasActiveSubscription) {
    throw new ErrorHandler(
      'The referred user must have an active subscription before the referral can be claimed.',
      400
    );
  }

  // Update the referral status to APPROVED
  await existingReferral.update({ status: ReferrerStatus.CLAIMED });

  // Update referrer stats
  if (referrer.partner) {
    await updateReferrerStats(referrer.partner);
  }

  const referrerName = getFullName({
    firstName: referrer.firstName,
    lastName: referrer.lastName,
    middleName: referrer.middleName,
  });

  // Send Slack notification
  setImmediate(async () => {
    try {
      await SlackService.notify({
        location: getEnvironmentFromHost(host),
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Referral claimed: ${user.email}`,
        type: SlackEventType.REFERRAL_SIGNUP,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: 'CSM',
        body: `Referral claimed successfully.
Claimed by: ${user.firstName} ${user.lastName} (${user.email})
Referrer: ${referrerName} (${referrer.email})
Status: Claimed
Next step: Confirm referral claimed, process any applicable rewards for the referrer.`,
      });
      logger.info(
        `✅ Slack notification sent for referral claim: ${user.email}`
      );
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });

  // Send email notification to referrer
  setImmediate(async () => {
    try {
      await getQueue(EMAIL_QUEUE).add('referralClaimed', {
        type: 'referralClaimed',
        user: {
          name: referrer.firstName,
          email: referrer.email,
        },
        claimedUser: getFullName({
          firstName: user.firstName,
          lastName: user.lastName,
          middleName: user.middleName,
        }),
        frontendUrl: getFrontendUrl(),
      });
    } catch (error) {
      logger.error(
        'Failed to send email notification for referral claim:',
        error
      );
    }
  });

  logger.info(`Referral claimed successfully by user: ${userId}`);

  return {
    success: true,
    message: 'Referral claimed successfully',
    referrerName,
  };
};

/**
 * Send referral email to a potential referral
 */
export const handleSendReferralEmail = async (
  userId: string,
  referralData: ISendReferralEmailRequest,
  host: string
): Promise<ISendReferralEmailResponse> => {
  // Find the authenticated user
  const user = await User.findByPk(userId, {
    include: [
      {
        model: Partner,
        as: 'partner',
      },
    ],
  });

  if (!user) {
    throw new ErrorHandler('User not found', 404);
  }

  // Check if trying to refer themselves
  if (user.email.toLowerCase() === referralData.email.toLowerCase()) {
    throw new ErrorHandler('You cannot refer yourself', 400);
  }

  // Check if email already exists as registered user
  const existingEmailUser = await User.findOne({
    where: { email: referralData.email.toLowerCase() },
  });
  if (existingEmailUser) {
    throw new ErrorHandler(
      `User with email ${referralData.email} is already registered`,
      400
    );
  }

  // Check if phone number already exists as registered user
  if (referralData.phoneNumber) {
    const existingPhoneUser = await User.findOne({
      where: { phoneNumber: referralData.phoneNumber },
    });
    if (existingPhoneUser) {
      throw new ErrorHandler(
        `User with phone number ${referralData.phoneNumber} is already registered`,
        400
      );
    }
  }

  // Generate referral link
  let referralLink = '';
  const frontendUrl = getFrontendUrl();

  if (user.partner?.referralCode) {
    referralLink = `${frontendUrl}/register?ref=${user.partner.referralCode}`;
  } else {
    referralLink = `${frontendUrl}/register?ref=${user.email}-client`;
  }

  // Create PENDING referral record so the referrer can track this invite immediately
  try {
    const existingPending = await Referrer.findOne({
      where: {
        referredEmail: referralData.email.toLowerCase(),
        referrer: user.email.toLowerCase(),
      },
    });

    if (!existingPending) {
      await Referrer.create({
        userId: user.id,  // ← Use the authenticated user's ID
        referredEmail: referralData.email.toLowerCase(),
        referrer: user.email.toLowerCase(),
        referralStatus: RevenueStatus.PENDING,
      });
      logger.info(
        `Created PENDING referral record for invited email: ${referralData.email}`
      );
    }
  } catch (error) {
    logger.error(
      `Failed to create PENDING referral record for ${referralData.email}:`,
      error
    );
  }

  // Send referral email
  setImmediate(async () => {
    logger.info('Sending referrals email');
    try {
      await getQueue(EMAIL_QUEUE).add('sendReferral', {
        type: 'sendReferral',
        referral: {
          firstName: referralData.firstName,
          lastName: referralData.lastName,
          middleName: referralData.middleName,
          email: referralData.email,
          phoneNumber: referralData.phoneNumber,
        },
        referrer: {
          name: getFullName({
            firstName: user.firstName,
            lastName: user.lastName,
            middleName: user.middleName,
          }),
          email: user.email,
        },
        referralLink,
        frontendUrl,
      });
    } catch (error) {
      logger.error('Failed to send referral email:', error);
      throw new ErrorHandler('Failed to send referral email', 500);
    }
  });

  // Send Slack notification
  setImmediate(async () => {
    try {
      await SlackService.notify({
        location: getEnvironmentFromHost(host),
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Referral email sent: ${user.email}`,
        type: SlackEventType.REFERRAL_SIGNUP,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: 'CSM',
        body: `Referral invitation email sent.
Sent by: ${user.firstName} ${user.lastName} (${user.email})
Sent to: ${referralData.firstName} ${referralData.lastName} (${referralData.email})
Phone: ${referralData.phoneNumber}`,
      });
      logger.info(
        `✅ Slack notification sent for referral email: ${user.email}`
      );
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });

  logger.info(
    `Referral email sent by user: ${userId} to ${referralData.email}`
  );

  return {
    success: true,
    message: 'Referral email sent successfully',
    referralLink,
  };
};

/**
 * Bulk upload referrals from spreadsheet
 */
export const handleBulkUploadReferrals = async (
  userId: string,
  referrals: IBulkReferralItem[],
  host: string
): Promise<IBulkUploadReferralResponse> => {
  // Find the authenticated user
  const user = await User.findByPk(userId, {
    include: [
      {
        model: Partner,
        as: 'partner',
      },
    ],
  });

  if (!user) {
    throw new ErrorHandler('User not found', 404);
  }

  // Generate referral link
  let referralLink = '';
  const frontendUrl = getFrontendUrl();

  if (user.partner?.referralCode) {
    referralLink = `${frontendUrl}/register?ref=${user.partner.referralCode}`;
  } else {
    referralLink = `${frontendUrl}/register?ref=${user.email}-client`;
  }

  const failedEmails: string[] = [];

  // Count valid referrals before processing
  const validReferrals = referrals.filter((referral) => {
    if (user.email.toLowerCase() === referral.email.toLowerCase()) {
      failedEmails.push(referral.email);
      return false;
    }
    return true;
  });

  // Create PENDING referral records for all valid referrals
  for (const referral of validReferrals) {
    try {
      const exists = await Referrer.findOne({
        where: {
          referredEmail: referral.email.toLowerCase(),
          referrer: user.email.toLowerCase(),
        },
      });
      if (!exists) {
        await Referrer.create({
          userId: null,
          referredEmail: referral.email.toLowerCase(),
          referrer: user.email.toLowerCase(),
          referralStatus: RevenueStatus.PENDING,
        });
      }
    } catch (error) {
      logger.error(
        `Failed to create PENDING referral record for ${referral.email}:`,
        error
      );
    }
  }

  // Process each referral
  validReferrals.forEach((referral) => {
    setImmediate(async () => {
      try {
        await getQueue(EMAIL_QUEUE).add('sendReferral', {
          type: 'sendReferral',
          referral: {
            firstName: referral.firstName,
            lastName: referral.lastName,
            middleName: referral.middleName,
            email: referral.email,
            phoneNumber: referral.phoneNumber,
          },
          referrer: {
            name: getFullName({
              firstName: user.firstName,
              lastName: user.lastName,
              middleName: user.middleName,
            }),
            email: user.email,
          },
          referralLink,
          frontendUrl,
        });
      } catch (error) {
        logger.error(
          `Failed to send referral email to ${referral.email}:`,
          error
        );
      }
    });
  });

  // Send Slack notification immediately with correct counts
  setImmediate(async () => {
    try {
      await SlackService.notify({
        location: getEnvironmentFromHost(host),
        host,
        node: SlackNode.USER_MANAGEMENT,
        provider: SlackProvider.SYSTEM,
        severity: SlackSeverity.INFO,
        trigger: `Bulk referral emails sent: ${user.email}`,
        type: SlackEventType.REFERRAL_SIGNUP,
        channel: SlackChannel.TOWN_CRIER,
        teamMentions: 'CSM',
        body: `Bulk referral invitation emails queued.
Sent by: ${user.firstName} ${user.lastName} (${user.email})
Total Queued: ${validReferrals.length}
Total Attempted: ${referrals.length}
Skipped: ${failedEmails.length}`,
      });
      logger.info(
        `✅ Slack notification sent for bulk referral: ${user.email}`
      );
    } catch (error: any) {
      logger.error(`❌ Failed to send Slack notification: ${error.message}`);
    }
  });

  logger.info(
    `Bulk referral emails sent by user: ${userId}. Total Queued: ${validReferrals.length}, Skipped: ${failedEmails.length}`
  );

  return {
    success: true,
    message: `Successfully queued ${validReferrals.length} referral emails`,
    totalSent: validReferrals.length,
    failed: failedEmails.length,
    failedEmails,
  };
};
