import { business } from '../config/business.js';
import { env } from '../config/env.js';
import { flutterwaveClient } from '../services/flutterwave.js';
import { checkProcessingPayouts, createPayoutRun, lagosClock } from '../services/payouts.js';
import { PayoutRun } from '../models/index.js';
import { plural } from '../utils/plural.js';

// Every 5 minutes: asks Flutterwave about transfers in progress, and once a
// day (from PAYOUT_RUN_HOUR, Lagos time) creates the payout run for an admin
// to approve. Only while PAYOUTS_ENABLED=true.
export function startPayoutJob({ flutterwave = flutterwaveClient, intervalMs = 5 * 60_000 } = {}) {
  const tick = async () => {
    if (!env.payoutsEnabled) return;
    try {
      const updated = await checkProcessingPayouts({ flutterwave });
      if (updated) console.log(`[jobs] ${plural(updated, 'payout')} updated from Flutterwave`);
      const { day, hour } = lagosClock();
      // Once a day only: after an admin rejects today's run, a new one is made
      // only when an admin asks (Admin › Payouts › Create today's run now).
      if (hour >= business.payoutRunHour && !(await PayoutRun.exists({ $or: [{ day }, { status: 'awaiting_approval' }] }))) {
        const run = await createPayoutRun({ flutterwave });
        console.log(`[jobs] Payout run ${run.day}: ${plural(run.payoutCount, 'payout')} waiting for approval, ${run.held.length} held`);
      }
    } catch (err) {
      console.error(`[jobs] Payout job failed: ${err.message}`);
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return timer;
}
