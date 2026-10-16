const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

// Prices are stored as whole US cents.
export const formatUsd = (cents) => usd.format(cents / 100);

// 2550 -> "25.50", for price inputs.
export const centsToInput = (cents) => (cents == null ? '' : (cents / 100).toFixed(2));
