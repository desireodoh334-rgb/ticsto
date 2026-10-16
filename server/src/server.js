import { assertAuthConfig, assertEncryptionConfig, env } from './config/env.js';
import './config/business.js'; // validates business settings (e.g. SELLER_COUNTRIES) at startup
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';

assertAuthConfig();
assertEncryptionConfig();

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`[server] TICSTO API listening on http://localhost:${env.port} (${env.nodeEnv})`);
});

connectDB(env.mongoUri);

async function shutdown(signal) {
  console.log(`[server] ${signal} received, shutting down...`);
  server.close();
  await disconnectDB();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
