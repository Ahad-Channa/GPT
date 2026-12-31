const { scheduleCron } = require('./cronSchedule');
const Transaction = require('../models/Transaction');
const { sendCryptoPayout, refreshCryptoPayout, sweepStale } = require('../services/payouts/cryptoPayout');
const { isConfigured } = require('../services/payouts/nowpaymentsClient');

// Every few minutes: payouts that wait for NOWPayments are asked again (FINISHED completes them, the TXID is filled in),
// a payout that is `created` gets its 2FA confirmation again. `failed` and `unknown` are never touched here: a person checks them.
async function runCryptoPayoutJob({ env = process.env, now = Date.now(), logger = console, deps = {} } = {}) {
  if (!isConfigured(env)) return { skipped: true };
  const Tx = deps.Transaction || Transaction;
  const sweep = deps.sweepStale || sweepStale;
  const send = deps.sendCryptoPayout || sendCryptoPayout;
  const refresh = deps.refreshCryptoPayout || refreshCryptoPayout;

  const swept = await sweep({ now });
  const rows = await Tx.find({
    transactionType: 'withdrawal',
    method: { $in: ['litecoin', 'crypto'] },
    $or: [
      { status: 'pending', 'metadata.cryptoPayout.state': { $in: ['converting', 'created', 'sent'] } },
      { status: 'completed', 'metadata.cryptoPayout.txidPending': true },
    ],
  }).select('_id status metadata.cryptoPayout.state').lean();

  let checked = 0;
  for (const row of rows) {
    try {
      if (row.status === 'pending' && ['created', 'converting'].includes(row.metadata?.cryptoPayout?.state)) await send(row._id, { env, now });
      else await refresh(row._id, { env });
      checked += 1;
    } catch (err) {
      logger.error('[CRON] crypto payout check failed:', row._id, err.message);
    }
  }
  return { swept, checked };
}

if (process.env.NODE_ENV !== 'test') {
  scheduleCron('*/5 * * * *', async () => {
    try {
      const result = await runCryptoPayoutJob();
      if (!result.skipped && result.checked) console.log(`[CRON] Crypto payouts checked: ${result.checked}`);
    } catch (error) {
      console.error('[CRON] Error during crypto payout check:', error.message);
    }
  });
}

module.exports = { runCryptoPayoutJob };
