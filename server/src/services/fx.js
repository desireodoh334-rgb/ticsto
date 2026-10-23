import { business, PAYOUT_CURRENCIES } from '../config/business.js';
import { allFlutterwaveKeysAreTest, env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';

// Exchange rates for charging buyers in their local currency.
//
// Source: Flutterwave's rates API (same test keys as payments), as local
// currency per 1 US$. A rate is reused for up to 10 minutes. If Flutterwave
// can't be reached, the last rate is used for up to 60 minutes; after that
// checkout is refused with a clear message rather than guessing a rate.
// TEST MODE ONLY: if there's still no rate and all three Flutterwave keys are
// test keys, TEST_FALLBACK_NGN_RATE (default 1500) is used and the order is
// marked fxSource 'test_fallback', shown to buyers as "TEST RATE". With any
// live key this never applies (and the server refuses to start anyway).
// For development without keys, FX_MANUAL_NGN_PER_USD sets a fixed rate
// (refused in production).
//
// The rate is locked on each order at checkout. The buyer pays and the seller
// is paid (step 8) in the same currency at that same rate, so TICSTO carries
// no exchange-rate risk.

export const FRESH_MS = 10 * 60 * 1000;
export const STALE_LIMIT_MS = 60 * 60 * 1000;
const RATE_SCALE = 1_000_000n; // rates kept to 6 decimal places

const cache = new Map(); // currency -> { rate, fetchedAt }
export const clearRateCache = () => cache.clear();

// Buyers in a seller country pay in that country's currency (Nigeria: NGN);
// anyone else pays in US$.
export function chargeCurrencyFor(country) {
  return business.sellerCountries.includes(country) ? PAYOUT_CURRENCIES[country] : 'USD';
}

const UNAVAILABLE = 'We can’t confirm today’s exchange rate right now, so we can’t take orders for the moment. Please try again in a few minutes.';

// Plausible range for local-currency-per-US$ rates, to catch a bad response.
const SANE = { NGN: [100, 100_000] };

export async function getRate(currency, flutterwave, now = Date.now()) {
  if (currency === 'USD') return { rate: 1, source: 'fixed', fetchedAt: new Date(now) };
  if (env.fxManualNgnPerUsd && !env.isProduction && currency === 'NGN') {
    return { rate: Number(env.fxManualNgnPerUsd), source: 'manual', fetchedAt: new Date(now) };
  }

  const cached = cache.get(currency);
  if (cached && now - cached.fetchedAt < FRESH_MS) return { rate: cached.rate, source: 'flutterwave', fetchedAt: new Date(cached.fetchedAt) };

  try {
    const rate = await flutterwave.getRate(currency, 'USD');
    const [min, max] = SANE[currency] ?? [0, Infinity];
    if (!Number.isFinite(rate) || rate < min || rate > max) throw new Error(`implausible ${currency} rate: ${rate}`);
    cache.set(currency, { rate, fetchedAt: now });
    return { rate, source: 'flutterwave', fetchedAt: new Date(now) };
  } catch (err) {
    if (cached && now - cached.fetchedAt < STALE_LIMIT_MS) {
      console.warn(`[fx] Using the ${currency} rate from ${new Date(cached.fetchedAt).toISOString()}: ${err.message}`);
      return { rate: cached.rate, source: 'flutterwave', fetchedAt: new Date(cached.fetchedAt) };
    }
    if (currency === 'NGN' && allFlutterwaveKeysAreTest()) {
      console.warn(`[fx] TEST MODE: Flutterwave rate lookup failed (${err.message}); using TEST_FALLBACK_NGN_RATE ${env.testFallbackNgnRate}`);
      return { rate: env.testFallbackNgnRate, source: 'test_fallback', fetchedAt: new Date(now) };
    }
    console.error(`[fx] No usable ${currency} rate: ${err.message}`);
    throw new HttpError(503, err.status === 503 ? err.message : UNAVAILABLE);
  }
}

// US cents -> minor units of the charge currency (e.g. kobo), rounded half up,
// in exact integer arithmetic.
export function convertMinor(usdCents, rate) {
  const scaled = BigInt(Math.round(rate * Number(RATE_SCALE)));
  return Number((BigInt(usdCents) * scaled + RATE_SCALE / 2n) / RATE_SCALE);
}

// One order's amounts in the charge currency. Each part is converted, and the
// seller's net is derived, so total = commission + seller net exactly.
export function chargeAmounts(amounts, currency, fx) {
  const subtotalMinor = convertMinor(amounts.subtotalCents, fx.rate);
  const shippingMinor = convertMinor(amounts.shippingCents, fx.rate);
  const totalMinor = subtotalMinor + shippingMinor;
  const commissionMinor = convertMinor(amounts.commissionCents, fx.rate);
  return {
    currency,
    fxRate: fx.rate,
    fxSource: fx.source,
    fxLockedAt: fx.fetchedAt,
    subtotalMinor,
    shippingMinor,
    totalMinor,
    commissionMinor,
    sellerNetMinor: totalMinor - commissionMinor,
    processorFeeMinor: 0,
  };
}
