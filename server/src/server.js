import { assertAuthConfig, assertEncryptionConfig, assertPaymentConfig, env } from './config/env.js';
import './config/business.js'; // validates business settings (e.g. SELLER_COUNTRIES) at startup
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { startEscrowJob } from './jobs/escrow.js';
import { startPayoutJob } from './jobs/payouts.js';
import { startReconciliationJob } from './jobs/reconciliation.js';
import { startReservationJob } from './jobs/reservations.js';
import { missingCloudinaryVars } from './services/imageStore.js';

assertAuthConfig();
assertEncryptionConfig();
assertPaymentConfig(); // refuses live Flutterwave keys

if (!env.flutterwave.secretKey) {
  console.warn('[payments] FLW_SECRET_KEY not set in server/.env: payments and NGN rates are unavailable until it is (test key only).');
}
console.log(`[payouts] ${env.payoutsEnabled ? 'PAYOUTS_ENABLED=true: approved runs send test transfers' : 'Payouts are off (PAYOUTS_ENABLED=false): nothing is sent'}`);
if (!env.flutterwave.webhookHash) {
  console.warn('[payments] FLW_WEBHOOK_HASH not set: Flutterwave webhooks will be rejected.');
}

if (env.mail.provider === 'console') {
  console.log('[mail] MAIL_PROVIDER=console: emails (e.g. verification links) are printed here, not sent.');
}
console.log(`[sms] Phone verification is ${env.phoneVerification ? `ON (SMS_PROVIDER=${env.sms.provider})` : 'off (PHONE_VERIFICATION=off): numbers are collected, not checked'}`);

const missingImageVars = missingCloudinaryVars();
if (missingImageVars.length) {
  console.warn(`[images] ${missingImageVars.join(', ')} not set in server/.env: product photo uploads will be refused until they are.`);
}

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`[server] TICSTO API listening on http://localhost:${env.port} (${env.nodeEnv})`);
});

connectDB(env.mongoUri);
startReservationJob();
startEscrowJob();
startPayoutJob();
startReconciliationJob();

async function shutdown(signal) {
  console.log(`[server] ${signal} received, shutting down...`);
  server.close();
  await disconnectDB();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
