import './env.js';

// Who absorbs the Flutterwave processing fee on a sale.
export const FEE_PAYERS = Object.freeze(['platform', 'seller', 'buyer']);

function readNumber(name, fallback, { min, max } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || (min !== undefined && value < min) || (max !== undefined && value > max)) {
    throw new Error(`Invalid ${name}: "${raw}"`);
  }
  return value;
}

function readEnum(name, allowed, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!allowed.includes(raw)) {
    throw new Error(`Invalid ${name}: "${raw}" (expected one of ${allowed.join(', ')})`);
  }
  return raw;
}

export const business = Object.freeze({
  baseCurrency: 'USD',

  // Default commission on the item subtotal (shipping is not commissioned).
  // Category.commissionRate and Shop.commissionRateOverride can replace it.
  commissionRate: readNumber('COMMISSION_RATE', 0.05, { min: 0, max: 1 }),

  // Days after the seller marks an order shipped before escrow auto-releases.
  escrowDays: readNumber('ESCROW_DAYS', 14, { min: 1 }),

  processorFeePayer: readEnum('PROCESSOR_FEE_PAYER', FEE_PAYERS, 'platform'),

  // FX rate is locked when the payout is sent; TICSTO absorbs any difference.
  fxRiskBearer: 'platform',
});
