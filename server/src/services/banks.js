import { HttpError } from '../utils/HttpError.js';

// Flutterwave's list of Nigerian banks, which sellers pick from (decision 8.2).
// It includes mobile-money banks such as OPay and PalmPay. Cached for a day.
const TTL_MS = 24 * 60 * 60 * 1000;
let cache = null; // { list, byCode, at }
export const clearBankCache = () => {
  cache = null;
};

const UNAVAILABLE = 'We couldn’t load the list of banks right now. Please try again in a few minutes.';

export async function bankList(flutterwave, now = Date.now()) {
  if (cache && now - cache.at < TTL_MS) return cache.list;
  let list;
  try {
    list = await flutterwave.getBanks('NG');
  } catch (err) {
    if (cache) return cache.list; // keep using yesterday's list
    console.error(`[payouts] Bank list unavailable: ${err.message}`);
    throw new HttpError(503, UNAVAILABLE);
  }
  if (!list?.length) throw new HttpError(503, UNAVAILABLE);
  list = [...new Map(list.filter((b) => b.code && b.name).map((b) => [b.code, { code: b.code, name: b.name.trim() }])).values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const [label, re] of [['OPay', /opay|paycom/i], ['PalmPay', /palm\s*pay/i]]) {
    if (!list.some((b) => re.test(b.name))) console.warn(`[payouts] Flutterwave's bank list has no ${label}; sellers can't choose it.`);
  }
  cache = { list, byCode: new Map(list.map((b) => [b.code, b])), at: now };
  return list;
}

// The bank with this code, or null.
export async function findBank(flutterwave, code) {
  await bankList(flutterwave);
  return cache.byCode.get(String(code)) ?? null;
}
