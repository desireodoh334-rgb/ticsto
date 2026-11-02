import { normalizeEmail } from './email.js';

// "Remember my email" on the sign-in page: ONLY the email address is kept in
// this browser's localStorage. Never the password or any token (the session is
// an httpOnly cookie that page scripts can't read). Storage can be missing or
// blocked (private windows, disabled site data), so every access is guarded.
export const REMEMBER_KEY = 'ticsto.rememberedEmail';

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function getRememberedEmail(storage = defaultStorage()) {
  try {
    const value = storage?.getItem(REMEMBER_KEY);
    return value ? normalizeEmail(value) : '';
  } catch {
    return '';
  }
}

// remember = true stores the email; false removes anything stored.
export function setRememberedEmail(email, remember, storage = defaultStorage()) {
  try {
    const value = normalizeEmail(email);
    if (remember && value) storage?.setItem(REMEMBER_KEY, value);
    else storage?.removeItem(REMEMBER_KEY);
  } catch {
    // Not available on this device: nothing to remember or clear.
  }
}
