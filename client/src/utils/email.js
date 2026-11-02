// Emails are compared in lower case with no spaces around them.
export const normalizeEmail = (value) => String(value ?? '').trim().toLowerCase();

// Attributes for email inputs: no auto-capitals or spell-check, email keyboard.
// `autoComplete` is "username" on sign-in (pairs with the password for
// password managers) and "email" on sign-up.
export const emailInputProps = (autoComplete) => ({
  type: 'email',
  inputMode: 'email',
  autoComplete,
  autoCapitalize: 'none',
  autoCorrect: 'off',
  spellCheck: false,
});
