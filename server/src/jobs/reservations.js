import { releaseExpiredReservations } from '../services/stock.js';
import { plural } from '../utils/plural.js';

// Releases expired stock reservations once a minute.
export function startReservationJob(intervalMs = 60_000) {
  const timer = setInterval(async () => {
    try {
      const released = await releaseExpiredReservations();
      if (released) console.log(`[jobs] Released stock for ${plural(released, 'unpaid order')}`);
    } catch (err) {
      console.error(`[jobs] Reservation release failed: ${err.message}`);
    }
  }, intervalMs);
  timer.unref();
  return timer;
}
