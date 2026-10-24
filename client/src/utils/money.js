const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

// Prices are stored as whole US cents.
export const formatUsd = (cents) => usd.format(cents / 100);

// 2550 -> "25.50", for price inputs.
export const centsToInput = (cents) => (cents == null ? '' : (cents / 100).toFixed(2));

const formatters = {};
// Amounts in a currency's minor unit (kobo for NGN, cents for USD).
export function formatMoney(minor, currency) {
  formatters[currency] ??= new Intl.NumberFormat('en-NG', { style: 'currency', currency });
  return formatters[currency].format(minor / 100);
}

// "₦1,530.75 per US$1"
export const formatRate = (rate, currency) => `${formatMoney(Math.round(rate * 100), currency)} per US$1`;

// "23 Oct 2026"
export const formatDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

// "25 Oct 2026, 14:30"
export const formatDateTime = (d) => (d ? `${formatDate(d)}, ${new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '');
