import { releaseDueEscrow } from '../services/escrow.js';
import { plural } from '../utils/plural.js';

// Releases escrow for shipped orders past ESCROW_DAYS, every 10 minutes.
export function startEscrowJob(intervalMs = 10 * 60_000) {
  const timer = setInterval(async () => {
    try {
      const released = await releaseDueEscrow();
      if (released) console.log(`[jobs] Released escrow for ${plural(released, 'order')}`);
    } catch (err) {
      console.error(`[jobs] Escrow release failed: ${err.message}`);
    }
  }, intervalMs);
  timer.unref();
  return timer;
}
