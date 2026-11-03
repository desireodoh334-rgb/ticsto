// A referral code from a shared link (/seller?ref=TIC-XXXXXX), kept in this
// browser for 30 days so it survives signing up or in, and coming back later
// (decision G25). Only the code is stored. Cleared once an application is sent.
export const REFERRAL_KEY = 'ticsto.referralCode';
export const REFERRAL_DAYS = 30;
// Same alphabet as the server's codes: no 0/O or 1/I.
const FORMAT = /^TIC-[2-9A-HJ-NP-Z]{6}$/;

export const normalizeReferralCode = (value) => String(value ?? '').trim().toUpperCase();
export const isReferralCode = (value) => FORMAT.test(normalizeReferralCode(value));

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function saveReferralCode(value, { now = Date.now(), storage = defaultStorage() } = {}) {
  const code = normalizeReferralCode(value);
  if (!FORMAT.test(code)) return false;
  try {
    storage?.setItem(REFERRAL_KEY, JSON.stringify({ code, expiresAt: now + REFERRAL_DAYS * 24 * 60 * 60 * 1000 }));
    return true;
  } catch {
    return false;
  }
}

// The saved code, or '' when there is none, it expired, or it isn't valid.
export function getReferralCode({ now = Date.now(), storage = defaultStorage() } = {}) {
  try {
    const raw = storage?.getItem(REFERRAL_KEY);
    if (!raw) return '';
    const { code, expiresAt } = JSON.parse(raw);
    if (FORMAT.test(code) && Number(expiresAt) > now) return code;
    storage.removeItem(REFERRAL_KEY);
  } catch {
    // unreadable or blocked: treat as none
  }
  return '';
}

export function clearReferralCode({ storage = defaultStorage() } = {}) {
  try {
    storage?.removeItem(REFERRAL_KEY);
  } catch {
    // nothing to clear
  }
}

// Saves ?ref=… from a URL's query string, if it is a valid code.
export function captureReferralCode(search, options) {
  try {
    const ref = new URLSearchParams(search).get('ref');
    return ref ? saveReferralCode(ref, options) : false;
  } catch {
    return false;
  }
}
