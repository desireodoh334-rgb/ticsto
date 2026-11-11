import { env } from '../../config/env.js';

// Sends SMS through one provider, chosen with SMS_PROVIDER. Same shape as the
// mailer: { name, send({ to, text }) }. Only used when PHONE_VERIFICATION=on.
//
//   console  prints the message in the server terminal (development)
//   termii | africastalking | twilio  accepted as settings, not connected yet
export const SMS_PROVIDERS = ['console', 'termii', 'africastalking', 'twilio'];

export function createSms({ provider = env.sms.provider, production = env.isProduction } = {}) {
  if (!SMS_PROVIDERS.includes(provider)) throw new Error(`Invalid SMS_PROVIDER: "${provider}" (expected one of ${SMS_PROVIDERS.join(', ')})`);
  if (provider === 'console') {
    return {
      name: 'console',
      async send({ to, text }) {
        // Codes never go to production logs.
        console.log(`[sms] To ${to} (SMS_PROVIDER=console, not really sent): ${production ? '(message hidden in production)' : text}`);
        return { id: `console-${Date.now()}` };
      },
    };
  }
  return {
    name: provider,
    async send() {
      throw new Error(`SMS_PROVIDER=${provider} is set, but TICSTO doesn’t send through ${provider} yet. Use SMS_PROVIDER=console for now.`);
    },
  };
}
