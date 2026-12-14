const Conversion = require('../../models/Conversion');
const ClickLog = require('../../models/ClickLog');
const DirectOffer = require('../../models/DirectOffer');
const Settings = require('../../models/Settings');
const Transaction = require('../../models/Transaction');
const User = require('../../models/User');
const notify = require('../../utils/notify');
const { emitToUser, emitWalletUpdate } = require('../../utils/walletEvents');
const { broadcastNewEarning } = require('../../utils/earningFeed');
const { processVipLevelUp } = require('../../utils/vipUtils');
const { getEarningHoldDecision, REAL_OFFER_EARNING_TYPES } = require('../../utils/earningTypes');
const { referralHoldFromOffer } = require('../../utils/referralHold');
const { findCreditedConversionForClickLog } = require('../tracking/conversionService');
const { DIRECT_OFFER_SOURCE_LABEL } = require('../tracking/directOfferProvider');
const { humanizeDisplayLabel } = require('../../utils/displayLabels');
const { createOne, runAtomic, withSession } = require('./atomicRunner');

const ACTIVE_CREDIT_STATUSES = ['completed', 'hold'];

const isActiveCreditTransaction = (transaction) =>
  Boolean(transaction) &&
  ACTIVE_CREDIT_STATUSES.includes(transaction.status) &&
  Number(transaction.amount) > 0;

// Finds an existing reward ledger transaction already associated with a click.
// Used together with credited-conversion lookup and clickLog.transactionId so the
// double-credit guard still works for historical/incomplete records where
// ClickLog.transactionId is missing. Never the sole source of truth.
const findExistingClickRewardTransaction = async ({ clickLog, transactionModel = Transaction, session } = {}) => {
  if (!clickLog) return null;
  const clickId = clickLog.clickId;
  const candidates = [];
  if (clickLog.transactionId) {
    candidates.push(await queryOne(transactionModel.findById(clickLog.transactionId), session));
  }
  if (clickId) {
    candidates.push(await queryOne(transactionModel.findOne({ externalId: `direct:${clickId}` }), session));
    if (typeof transactionModel.findOne === 'function') {
      candidates.push(await queryOne(transactionModel.findOne({
        'metadata.clickId': clickId,
        transactionType: { $in: REAL_OFFER_EARNING_TYPES },
        amount: { $gt: 0 },
        status: { $in: ACTIVE_CREDIT_STATUSES },
      }), session));
    }
  }
  return candidates.find(isActiveCreditTransaction) || null;
};

const rewardExternalId = (conversionId) => `conversion:${conversionId}:reward`;
const referralExternalId = (conversionId) => `conversion:${conversionId}:referral`;

const SINGLE_STEP_LABEL = 'Offer Reward';

// Human-readable direct-offer ledger label. The title is snapshotted on the
// click; the goal label comes from the trusted click-time goal snapshot.
// Single-step offers show just the offer title (no generic suffix); multi-step
// offers keep the specific goal/step name. The generic label is only used when
// there is no meaningful title at all.
const buildDirectOfferRewardDescription = ({ offerTitle, stepLabel } = {}) => {
  const title = String(offerTitle || '').trim();
  const step = String(stepLabel || '').trim();
  if (title) return step ? `${title} - ${step}` : title;
  return step || SINGLE_STEP_LABEL;
};

const applyUpdate = (doc, update = {}) => {
  if (!doc || !update.$set) return doc;
  Object.assign(doc, update.$set);
  return doc;
};

const queryOne = async (query, session) => withSession(query, session);

const findTransactionByExternalId = (transactionModel, externalId, session) =>
  queryOne(transactionModel.findOne({ externalId }), session);

const ensureSameTransactionIntent = (existing, payload) => {
  if (!existing) return;
  const sameConversion = String(existing.conversionId || '') === String(payload.conversionId || '');
  const sameUser = String(existing.userId || '') === String(payload.userId || '');
  const sameType = existing.transactionType === payload.transactionType;
  const sameAmount = Number(existing.amount) === Number(payload.amount);
  if (!sameConversion || !sameUser || !sameType || !sameAmount) {
    throw new Error(`Conflicting transaction exists for externalId ${payload.externalId}.`);
  }
};

const createTransactionIdempotent = async ({ transactionModel, payload, session }) => {
  const existing = await findTransactionByExternalId(transactionModel, payload.externalId, session);
  if (existing) {
    ensureSameTransactionIntent(existing, payload);
    return { transaction: existing, created: false };
  }
  try {
    return { transaction: await createOne(transactionModel, payload, session), created: true };
  } catch (error) {
    if (error?.code === 11000) {
      const transaction = await findTransactionByExternalId(transactionModel, payload.externalId, session);
      if (transaction) {
        ensureSameTransactionIntent(transaction, payload);
        return { transaction, created: false };
      }
    }
    throw error;
  }
};

const loadConversion = async (conversionModel, conversionOrId, session) => {
  if (conversionOrId && typeof conversionOrId === 'object' && conversionOrId._id) return conversionOrId;
  return queryOne(conversionModel.findById(conversionOrId), session);
};

const claimRewardConversion = async (conversionModel, conversionId, session) =>
  conversionModel.findOneAndUpdate(
    {
      _id: conversionId,
      internalStatus: 'approved',
      processingState: { $in: ['claimed', 'failed'] },
      rewardTransactionId: null,
    },
    { $set: { processingState: 'processing', errorReason: '' } },
    { new: true, session }
  );

const markRewardFailed = async (conversionModel, conversionId, error, session) =>
  conversionModel.findByIdAndUpdate(
    conversionId,
    { $set: { processingState: 'failed', errorReason: error.message || 'Reward processing failed.' } },
    { session }
  );

const createReferralReward = async ({ settingsModel, transactionModel, userModel, rewardTx, user, rewardAmount, session }) => {
  if (!user?.referredBy || rewardAmount <= 0) return null;
  const settings = await queryOne(settingsModel.getSingleton(), session);
  const referrer = await queryOne(userModel.findById(user.referredBy), session);
  if (!referrer) return null;

  const globalPct = settings.referralConfig?.globalPercentage ?? 5;
  const pct = user.referralPercentage != null && user.referralPercentage > 0 ? user.referralPercentage : globalPct;
  const amount = Math.floor(rewardAmount * (pct / 100));
  if (amount <= 0) return null;

  // Exactly the hold of the offer earning it comes from (none = credited at once).
  const { status, holdUntil } = referralHoldFromOffer(rewardTx);
  const { transaction } = await createTransactionIdempotent({
    transactionModel,
    session,
    payload: {
      userId: referrer._id,
      transactionType: 'referral_reward',
      sourceType: 'referral',
      sourceId: rewardTx._id,
      linkedTransactionId: rewardTx._id,
      conversionId: rewardTx.conversionId,
      amount,
      balanceAfter: referrer.walletBalance || 0,
      description: 'Referral Reward from Offer',
      status,
      holdUntil,
      externalId: referralExternalId(rewardTx.conversionId),
      metadata: {
        sourceUserId: user._id,
        rewardTransactionId: rewardTx._id,
        walletApplied: false,
      },
    },
  });

  if (transaction.status === 'completed' && transaction.metadata?.walletApplied === true) return transaction;

  const referrerUpdate = status === 'completed'
    ? {
      $inc: { walletBalance: amount, referralEarnings: amount },
      $addToSet: { appliedFinancialTransactionIds: transaction._id },
    }
    : {
      $inc: { referralEarnings: amount },
      $addToSet: { appliedFinancialTransactionIds: transaction._id },
    };
  const updatedReferrer = await userModel.findOneAndUpdate(
    { _id: referrer._id, appliedFinancialTransactionIds: { $ne: transaction._id } },
    referrerUpdate,
    { new: true, session }
  );
  await userModel.updateOne({ _id: user._id }, { $inc: { commissionGenerated: updatedReferrer ? amount : 0 } }, { session });

  if (updatedReferrer) {
    transaction.balanceAfter = status === 'completed' ? updatedReferrer.walletBalance : referrer.walletBalance || 0;
    transaction.metadata = { ...(transaction.metadata || {}), walletApplied: status === 'completed' };
    if (typeof transaction.save === 'function') await transaction.save({ session });
  }
  return transaction;
};

const processReward = async ({
  conversion,
  conversionId,
  models = {},
  hooks = {},
  runInTransaction,
  failurePoint = '',
} = {}) => {
  const conversionModel = models.Conversion || Conversion;
  const clickLogModel = models.ClickLog || ClickLog;
  const directOfferModel = models.DirectOffer || DirectOffer;
  const settingsModel = models.Settings || Settings;
  const transactionModel = models.Transaction || Transaction;
  const userModel = models.User || User;

  const sideEffects = [];
  const result = await runAtomic(async ({ session, strategy }) => {
    if (failurePoint === 'before-claim') throw new Error('Injected reward failure before claim.');

    const initialConversion = await loadConversion(conversionModel, conversion || conversionId, session);
    if (!initialConversion) return { ok: false, reason: 'Conversion not found.', strategy };
    if (initialConversion.internalStatus !== 'approved') return { ok: false, reason: 'Conversion is not approved.', conversion: initialConversion, strategy };
    if (initialConversion.processingState === 'processed' && initialConversion.rewardTransactionId) {
      const existingReward = await queryOne(transactionModel.findById(initialConversion.rewardTransactionId), session);
      return { ok: true, duplicate: true, conversion: initialConversion, rewardTransaction: existingReward, strategy };
    }
    if (['reversed', 'reversal_processing'].includes(initialConversion.processingState) || initialConversion.internalStatus === 'reversed') {
      return { ok: false, reason: 'Reversed conversion cannot be rewarded.', conversion: initialConversion, strategy };
    }

    const claimed = await claimRewardConversion(conversionModel, initialConversion._id, session);
    if (!claimed) {
      const current = await queryOne(conversionModel.findById(initialConversion._id), session);
      if (current?.processingState === 'processed' && current.rewardTransactionId) {
        const existingReward = await queryOne(transactionModel.findById(current.rewardTransactionId), session);
        return { ok: true, duplicate: true, conversion: current, rewardTransaction: existingReward, strategy };
      }
      return { ok: false, reason: 'Conversion is not eligible for reward claim.', conversion: current || initialConversion, strategy };
    }

    try {
      if (failurePoint === 'after-claim-before-transaction') throw new Error('Injected reward failure after claim.');

      const clickLog = await queryOne(clickLogModel.findById(claimed.clickLogId), session);
      if (!clickLog) throw new Error('Tracked click not found for reward.');
      const user = await queryOne(userModel.findById(claimed.userId), session);
      if (!user) throw new Error('User not found for reward.');
      if (user.isBanned) throw new Error('Banned user cannot receive reward.');

      // Double-credit guard for single-step conversions. The same click may have
      // already been credited through another path (legacy click approval or a
      // different conversion) whose ClickLog.transactionId is missing, so we also
      // look for an existing credited Conversion and an existing reward ledger
      // transaction for the click. On a hit we link the existing ledger instead
      // of crediting again. Multi-step goals are excluded (each goal has its own
      // conversion and legitimately shares the click).
      if (!claimed.goalKey && !clickLog.goalsSnapshot) {
        const existingConversion = await findCreditedConversionForClickLog({
          clickLogId: clickLog._id,
          excludeConversionId: claimed._id,
          conversionModel,
          session,
        });
        const existingRewardTx = existingConversion?.rewardTransactionId
          ? await queryOne(transactionModel.findById(existingConversion.rewardTransactionId), session)
          : await findExistingClickRewardTransaction({ clickLog, transactionModel, session });
        if (existingConversion || isActiveCreditTransaction(existingRewardTx)) {
          const linkedTransactionId = existingRewardTx?._id || existingConversion?.rewardTransactionId || null;
          const duplicated = await conversionModel.findByIdAndUpdate(
            claimed._id,
            { $set: { processingState: 'processed', rewardTransactionId: linkedTransactionId, errorReason: '' } },
            { new: true, session }
          );
          return {
            ok: true,
            duplicate: true,
            conversion: duplicated || applyUpdate(claimed, { $set: { processingState: 'processed', rewardTransactionId: linkedTransactionId } }),
            rewardTransaction: existingRewardTx,
            strategy,
          };
        }
      }

      // Reward amount always comes from the trusted click-time snapshot.
      // Goal conversions use the goal's snapshotted amount; single-step offers
      // keep using the offer reward amount exactly as before.
      let rewardAmount;
      if (claimed.goalKey) {
        const goalSnapshot = clickLog.goalsSnapshot?.[claimed.goalKey];
        if (!goalSnapshot) throw new Error('Trusted goal snapshot not found for reward.');
        rewardAmount = Number(goalSnapshot.amount);
        if (!Number.isSafeInteger(rewardAmount) || rewardAmount <= 0) throw new Error('Invalid trusted goal reward amount.');
      } else {
        rewardAmount = Number(clickLog.rewardAmount);
        if (!Number.isSafeInteger(rewardAmount) || rewardAmount <= 0) throw new Error('Invalid trusted click reward amount.');
        if (
          clickLog.rewardSnapshot?.amount !== undefined &&
          Number(clickLog.rewardSnapshot.amount) !== rewardAmount
        ) {
          throw new Error('Click reward snapshot is inconsistent.');
        }
      }
      const externalId = rewardExternalId(claimed._id);
      const balanceBefore = user.walletBalance || 0;
      const settings = await queryOne(settingsModel.getSingleton(), session);
      const directOfferId = claimed.offerId || clickLog.offerId || claimed.campaignId || null;
      let directOffer = null;
      if (directOfferId && typeof directOfferModel.findById === 'function') {
        directOffer = await queryOne(directOfferModel.findById(directOfferId), session);
      }
      const holdDecision = getEarningHoldDecision(settings, rewardAmount, new Date(), {
        directOfferConfig: directOffer,
      });

      const goalSnapshot = claimed.goalKey ? clickLog.goalsSnapshot?.[claimed.goalKey] : null;
      const stepLabel = claimed.goalKey
        ? String(goalSnapshot?.label || claimed.goalKey).trim()
        : '';
      const offerTitle = String(clickLog.offerTitle || directOffer?.title || '').trim();
      const isDirectOffer = Boolean(
        claimed.offerId ||
        clickLog.offerId ||
        claimed.providerId === 'direct' ||
        claimed.campaignType === 'direct_offer'
      );
      const description = isDirectOffer
        ? buildDirectOfferRewardDescription({ offerTitle, stepLabel })
        : `Direct offer reward${clickLog.offerId ? '' : ' conversion'}`;

      const { transaction: rewardTx } = await createTransactionIdempotent({
        transactionModel,
        session,
        payload: {
          userId: user._id,
          transactionType: 'direct_offer_reward',
          amount: rewardAmount,
          balanceAfter: balanceBefore,
          description,
          status: 'pending',
          holdUntil: holdDecision.holdUntil,
          sourceType: isDirectOffer ? 'direct_offer' : 'offer',
          sourceId: claimed.offerId || clickLog.offerId || claimed.campaignId || null,
          conversionId: claimed._id,
          metadata: {
            clickId: claimed.clickId,
            providerId: claimed.providerId,
            providerName: isDirectOffer ? DIRECT_OFFER_SOURCE_LABEL : (claimed.providerId || null),
            advertiserTransactionId: claimed.providerTransactionId,
            advertiserPayout: claimed.payout?.amount || 0,
            goalKey: claimed.goalKey || null,
            offerTitle,
            stepLabel,
            goalLabel: claimed.goalKey ? stepLabel : null,
            // Display-only: number of enabled goals in the immutable click-time
            // snapshot (0 = single-reward offer). Used by the Live Feed to tell
            // a one-goal offer from a genuinely multi-step offer. Never used for
            // matching, rewards or idempotency.
            enabledGoalCount: clickLog.goalsSnapshot && typeof clickLog.goalsSnapshot === 'object'
              ? Object.keys(clickLog.goalsSnapshot).length
              : 0,
            walletApplied: false,
            holdApplied: holdDecision.status === 'hold',
            holdDays: holdDecision.holdDays,
            // Rewards from a test-mode offer (only visible to selected users)
            // stay out of the public Live Feed.
            ...(directOffer?.visibility === 'selected' && { testOffer: true }),
          },
          externalId,
        },
      });

      if (failurePoint === 'after-transaction-before-wallet') throw new Error('Injected reward failure after transaction.');

      const updatedUser = await userModel.findOneAndUpdate(
        { _id: user._id, appliedFinancialTransactionIds: { $ne: rewardTx._id } },
        {
          $inc: { walletBalance: holdDecision.walletCredit, totalEarned: rewardAmount },
          $addToSet: { appliedFinancialTransactionIds: rewardTx._id },
        },
        { new: true, session }
      );
      const effectiveUser = updatedUser || await queryOne(userModel.findById(user._id), session);
      if (!effectiveUser) throw new Error('Failed to update user wallet.');

      if (failurePoint === 'after-wallet-before-finalize') throw new Error('Injected reward failure after wallet.');

      rewardTx.status = holdDecision.status;
      rewardTx.balanceAfter = effectiveUser.walletBalance;
      rewardTx.holdUntil = holdDecision.holdUntil;
      rewardTx.metadata = {
        ...(rewardTx.metadata || {}),
        walletApplied: holdDecision.walletCredit > 0,
        holdApplied: holdDecision.status === 'hold',
        holdDays: holdDecision.holdDays,
      };
      if (typeof rewardTx.save === 'function') await rewardTx.save({ session });

      await clickLogModel.findByIdAndUpdate(
        clickLog._id,
        {
          $set: {
            status: 'approved',
            convertedAt: new Date(),
            advertiserPayout: claimed.payout?.amount || 0,
            transactionId: rewardTx._id,
          },
        },
        { session }
      );

      const finalized = await conversionModel.findByIdAndUpdate(
        claimed._id,
        {
          $set: {
            processingState: 'processed',
            rewardTransactionId: rewardTx._id,
            rewardAmount,
            errorReason: '',
          },
        },
        { new: true, session }
      );

      if (claimed.offerId) {
        await directOfferModel.findByIdAndUpdate(claimed.offerId, { $inc: { totalApproved: 1 } }, { session });
      }

      const referralTransaction = await createReferralReward({
        settingsModel,
        transactionModel,
        userModel,
        rewardTx,
        user,
        rewardAmount,
        session,
      });

      sideEffects.push({
        user: effectiveUser,
        rewardAmount,
        rewardTx,
        referralTransaction,
        walletApplied: holdDecision.walletCredit > 0,
        rewardLabel: stepLabel || offerTitle || description,
        offerTitle,
        stepLabel,
      });
      return { ok: true, duplicate: false, conversion: finalized || applyUpdate(claimed, { $set: { processingState: 'processed', rewardTransactionId: rewardTx._id } }), rewardTransaction: rewardTx, referralTransaction, walletBalance: effectiveUser.walletBalance, strategy };
    } catch (error) {
      await markRewardFailed(conversionModel, claimed._id, error, session);
      throw error;
    }
  }, { runInTransaction });

  for (const effect of sideEffects) {
    // Real-time Live Feed update for every open browser (no refresh needed).
    try {
      (hooks.broadcastNewEarning || broadcastNewEarning)({ transaction: effect.rewardTx, user: effect.user });
    } catch (error) {
      console.warn('[rewardService] Live Feed broadcast failed:', error.message);
    }
    // The referrer's affiliate earning appears in the Live Feed too.
    if (effect.referralTransaction?.userId) {
      try {
        const referrer = await userModel.findById(effect.referralTransaction.userId)
          .select('displayName avatarUrl isPrivate')
          .lean();
        if (referrer) {
          (hooks.broadcastNewEarning || broadcastNewEarning)({ transaction: effect.referralTransaction, user: referrer });
        }
      } catch (error) {
        console.warn('[rewardService] Live Feed referral broadcast failed:', error.message);
      }
    }
    try {
      const isHeld = effect.rewardTx.status === 'hold';
      const rewardLabel = humanizeDisplayLabel(
        (String(effect.rewardLabel || '').trim() || 'this offer').slice(0, 150)
      );
      // Use the actual transaction hold window (holdUntil) rather than a fixed 30.
      const holdUntil = effect.rewardTx?.holdUntil ? new Date(effect.rewardTx.holdUntil) : null;
      const holdDays = holdUntil
        ? Math.max(1, Math.ceil((holdUntil.getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
        : 0;
      const notificationMessage = isHeld
        ? `You earned +${effect.rewardAmount.toLocaleString()} coins for completing "${rewardLabel}". It is on hold for ${holdDays} days.`
        : `You earned +${effect.rewardAmount.toLocaleString()} coins for completing "${rewardLabel}". The reward is available now.`;

      await (hooks.notify || notify)(
        effect.user._id,
        'direct_offer_reward',
        isHeld ? 'Offer Reward on Hold' : 'Offer Completed!',
        notificationMessage,
        {
          txId: effect.rewardTx._id,
          amount: effect.rewardAmount,
          offerTitle: effect.offerTitle || null,
          stepLabel: effect.stepLabel || null,
          rewardLabel,
          holdDays,
          holdUntil: holdUntil ? holdUntil.toISOString() : null,
          isHeld,
        }
      );
      if (effect.walletApplied) {
        (hooks.emitWalletUpdate || emitWalletUpdate)(effect.user.firebaseUid, effect.user.walletBalance);
      }
      await (hooks.processVipLevelUp || processVipLevelUp)(effect.user, effect.rewardAmount, emitToUser);
    } catch (error) {
      console.error('[rewardService] Post-commit side effect failed:', error.message);
    }
  }

  return result;
};

module.exports = {
  processReward,
  buildDirectOfferRewardDescription,
  referralExternalId,
  rewardExternalId,
  findExistingClickRewardTransaction,
  isActiveCreditTransaction,
};
