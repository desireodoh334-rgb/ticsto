const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

// Prices are stored as whole US cents.
// Shows "—" when the amount is missing.
export const formatUsd = (cents) => (Number.isFinite(cents) ? usd.format(cents / 100) : '—');

// 2550 -> "25.50", for price inputs.
export const centsToInput = (cents) => (cents == null ? '' : (cents / 100).toFixed(2));

const formatters = {};
// Amounts in a currency's minor unit (kobo for NGN, cents for USD).
// Shows "—" when the amount or currency is missing.
export function formatMoney(minor, currency) {
  if (!Number.isFinite(minor) || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return '—';
  formatters[currency] ??= new Intl.NumberFormat('en-NG', { style: 'currency', currency });
  return formatters[currency].format(minor / 100);
}

// "₦1,530.75 per US$1"
export const formatRate = (rate, currency) => `${formatMoney(Math.round(rate * 100), currency)} per US$1`;

// "23 Oct 2026"
const validDate = (d) => d && !Number.isNaN(new Date(d).getTime());
export const formatDate = (d) => (validDate(d) ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

// "25 Oct 2026, 14:30"
export const formatDateTime = (d) => (validDate(d) ? `${formatDate(d)}, ${new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '');

// "1,234.50" (naira, as typed) -> 123450 kobo, or null if it isn't an amount.
export function majorToMinor(text) {
  const clean = String(text ?? '').replace(/[,\s₦]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}
