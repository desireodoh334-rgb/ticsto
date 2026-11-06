import { formatMoney } from '../../../utils/money.js';

// Shared formatting for the dashboard. Money stays in integer minor units
// (kobo) until it's shown.

export const naira = (minor) => formatMoney(minor ?? 0, 'NGN');

// "₦1.2M", for chart axes.
const compact = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', notation: 'compact', maximumFractionDigits: 1 });
export const nairaCompact = (minor) => compact.format((minor ?? 0) / 100);

// "6 Nov" / "Friday, 6 November 2026" for a YYYY-MM-DD Lagos day.
export const shortDay = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const longDay = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

// A % change badge: direction and words, so colour is never the only signal.
export function changeLabel(pct) {
  if (pct == null) return { direction: 'new', text: 'New', words: 'New this period' };
  if (pct > 0) return { direction: 'up', text: `${pct}%`, words: `Up ${pct}%` };
  if (pct < 0) return { direction: 'down', text: `${Math.abs(pct)}%`, words: `Down ${Math.abs(pct)}%` };
  return { direction: 'flat', text: '0%', words: 'No change' };
}

// Round an axis maximum up to a tidy number (1, 2, 2.5 or 5 × a power of 10).
export function niceMax(value) {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * power >= value);
  return step * power;
}

export function greeting(date = new Date()) {
  const h = date.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
