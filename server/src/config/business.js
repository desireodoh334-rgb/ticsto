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

// Currency each supported seller country is paid out in. A country must be
// listed here before it can be added to SELLER_COUNTRIES.
export const PAYOUT_CURRENCIES = Object.freeze({
  NG: 'NGN',
  GH: 'GHS',
  KE: 'KES',
  ZA: 'ZAR',
  UG: 'UGX',
  TZ: 'TZS',
  RW: 'RWF',
  ZM: 'ZMW',
  MW: 'MWK',
  EG: 'EGP',
  CM: 'XAF',
  CI: 'XOF',
  SN: 'XOF',
});

function readBool(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!['true', 'false'].includes(raw.toLowerCase())) throw new Error(`Invalid ${name}: "${raw}" (expected true or false)`);
  return raw.toLowerCase() === 'true';
}

// Comma-separated ISO country codes, e.g. "NG,GH,KE".
function readCountryList(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const codes = [...new Set(raw.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean))];
  const unknown = codes.filter((c) => !PAYOUT_CURRENCIES[c]);
  if (unknown.length || codes.length === 0) {
    throw new Error(
      `Invalid ${name}: "${raw}". Supported: ${Object.keys(PAYOUT_CURRENCIES).join(', ')} ` +
        '(add a country to PAYOUT_CURRENCIES in config/business.js first).'
    );
  }
  return codes;
}

export const business = Object.freeze({
  baseCurrency: 'USD',

  // Default commission on the item subtotal (shipping is not commissioned).
  // Category.commissionRate and Shop.commissionRateOverride can replace it.
  commissionRate: readNumber('COMMISSION_RATE', 0.05, { min: 0, max: 1 }),

  // Days after the seller marks an order shipped before escrow auto-releases.
  escrowDays: readNumber('ESCROW_DAYS', 14, { min: 1 }),

  // New-seller hold: a shop's orders shipped while it has fewer than
  // NEW_SELLER_ORDER_COUNT completed orders get NEW_SELLER_EXTRA_ESCROW_DAYS
  // added to the automatic release. Copied onto each order when it ships.
  newSellerOrderCount: readNumber('NEW_SELLER_ORDER_COUNT', 3, { min: 0 }),
  newSellerExtraEscrowDays: readNumber('NEW_SELLER_EXTRA_ESCROW_DAYS', 7, { min: 0, max: 90 }),

  // Hours after the buyer confirms delivery during which they can still
  // report a problem; the seller is paid when this window ends.
  confirmationDisputeHours: readNumber('CONFIRMATION_DISPUTE_HOURS', 48, { min: 1, max: 720 }),

  // Payouts (decisions 8.4): one daily run, created from this hour (Lagos
  // time); sellers owed less than the minimum carry over to the next run.
  payoutMinimumMinor: readNumber('PAYOUT_MINIMUM_NGN', 1000, { min: 0 }) * 100,
  payoutRunHour: readNumber('PAYOUT_RUN_HOUR', 9, { min: 0, max: 23 }),

  processorFeePayer: readEnum('PROCESSOR_FEE_PAYER', FEE_PAYERS, 'platform'),

  // Countries a seller's shop can be based in. Default: Nigeria only.
  sellerCountries: Object.freeze(readCountryList('SELLER_COUNTRIES', ['NG'])),

  // false = domestic only: the delivery address must be in the shop's country.
  allowCrossBorder: readBool('ALLOW_CROSS_BORDER', false),

  // How long checkout holds stock while the buyer pays.
  stockReservationMinutes: readNumber('STOCK_RESERVATION_MINUTES', 15, { min: 5, max: 60 }),

  // The exchange rate is locked on each order at checkout. Buyers pay and
  // sellers are paid in the same local currency at that rate, so TICSTO
  // carries no FX risk (decision 6.1). See services/fx.js.
  fxRateLockedAt: 'checkout',
});
