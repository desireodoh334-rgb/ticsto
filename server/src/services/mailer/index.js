import { env } from '../../config/env.js';

// Sends email through one provider, chosen with MAIL_PROVIDER. Every provider
// has the same shape: { name, send({ to, subject, text }) }.
//
//   console  prints the message in the server terminal (the default; for
//            development, so links can be clicked from there)
//   resend | brevo | smtp  accepted as settings, not connected yet: sending
//            fails with a clear message until one is wired up
//
// Used for email verification now, and later for forgot-password.
export const MAIL_PROVIDERS = ['console', 'resend', 'brevo', 'smtp'];

// In production the body (which holds sign-in or verification links) is never
// written to the logs; only who it was for and the subject.
function consoleProvider({ from, production }) {
  return {
    name: 'console',
    async send({ to, subject, text }) {
      const body = production ? '[mail] (message hidden: MAIL_PROVIDER=console in production; connect an email provider)' : text;
      console.log(`[mail] ----- email (MAIL_PROVIDER=console, not really sent) -----\n[mail] From: ${from}\n[mail] To: ${to}\n[mail] Subject: ${subject}\n${body}\n[mail] -----`);
      return { id: `console-${Date.now()}` };
    },
  };
}

function notConnected(name) {
  return {
    name,
    async send() {
      throw new Error(`MAIL_PROVIDER=${name} is set, but TICSTO doesn’t send through ${name} yet. Use MAIL_PROVIDER=console for now.`);
    },
  };
}

export function createMailer({ provider = env.mail.provider, from = env.mail.from, production = env.isProduction } = {}) {
  if (!MAIL_PROVIDERS.includes(provider)) throw new Error(`Invalid MAIL_PROVIDER: "${provider}" (expected one of ${MAIL_PROVIDERS.join(', ')})`);
  return provider === 'console' ? consoleProvider({ from, production }) : notConnected(provider);
}
