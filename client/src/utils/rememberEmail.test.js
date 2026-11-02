import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwordToggle } from '../components/form/passwordToggle.js';
import { emailInputProps, normalizeEmail } from './email.js';
import { getRememberedEmail, REMEMBER_KEY, setRememberedEmail } from './rememberEmail.js';

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}
const blocked = {
  getItem() {
    throw new Error('SecurityError');
  },
  setItem() {
    throw new Error('QuotaExceededError');
  },
  removeItem() {
    throw new Error('SecurityError');
  },
};

test('show/hide password: hidden by default, labelled for screen readers, pressed when shown', () => {
  assert.deepEqual(passwordToggle(false), { inputType: 'password', label: 'Show password', pressed: false });
  assert.deepEqual(passwordToggle(true), { inputType: 'text', label: 'Hide password', pressed: true });
});

test('emails are trimmed and lower-cased before sending', () => {
  assert.equal(normalizeEmail('  Ada.Okafor@Example.COM '), 'ada.okafor@example.com');
  assert.equal(normalizeEmail(undefined), '');
});

test('email inputs: email keyboard, no auto-capitals or spell-check, the right autocomplete', () => {
  assert.deepEqual(emailInputProps('username'), { type: 'email', inputMode: 'email', autoComplete: 'username', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false });
  assert.equal(emailInputProps('email').autoComplete, 'email');
});

test('"Remember my email" ticked stores only the email, normalised', () => {
  const s = memoryStorage();
  setRememberedEmail(' Ada@Example.com ', true, s);
  assert.deepEqual([...s.data.entries()], [[REMEMBER_KEY, 'ada@example.com']]);
  assert.equal(getRememberedEmail(s), 'ada@example.com');
});

test('unticked clears it', () => {
  const s = memoryStorage();
  setRememberedEmail('ada@example.com', true, s);
  setRememberedEmail('ada@example.com', false, s);
  assert.equal(s.data.size, 0);
  assert.equal(getRememberedEmail(s), '');
});

test('nothing but the email is ever written', () => {
  const s = memoryStorage();
  setRememberedEmail('ada@example.com', true, s);
  const all = JSON.stringify([...s.data.entries()]);
  assert.doesNotMatch(all, /password|token|session/i);
});

test('blocked or missing storage never breaks the sign-in page', () => {
  assert.equal(getRememberedEmail(blocked), '');
  assert.doesNotThrow(() => setRememberedEmail('ada@example.com', true, blocked));
  assert.doesNotThrow(() => setRememberedEmail('ada@example.com', false, blocked));
  assert.equal(getRememberedEmail(null), '');
  assert.doesNotThrow(() => setRememberedEmail('ada@example.com', true, null));
});
