import { assertAuthConfig, assertEncryptionConfig, env } from './config/env.js';
import './config/business.js'; // validates business settings (e.g. SELLER_COUNTRIES) at startup
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { startReservationJob } from './jobs/reservations.js';
import { missingCloudinaryVars } from './services/imageStore.js';

assertAuthConfig();
assertEncryptionConfig();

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

async function shutdown(signal) {
  console.log(`[server] ${signal} received, shutting down...`);
  server.close();
  await disconnectDB();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
