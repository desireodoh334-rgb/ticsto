import 'dotenv/config';

const nodeEnv = process.env.NODE_ENV || 'development';

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: Number(process.env.PORT) || 5000,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/ticsto',
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  flutterwave: {
    publicKey: process.env.FLW_PUBLIC_KEY,
    secretKey: process.env.FLW_SECRET_KEY,
    encryptionKey: process.env.FLW_ENCRYPTION_KEY,
    webhookHash: process.env.FLW_WEBHOOK_HASH,
  },
});

const PLACEHOLDER_SECRET = 'change-me-to-a-long-random-string';

// Called at startup so a missing or weak secret stops the server instead of
// silently signing logins with it.
export function assertAuthConfig() {
  const secret = env.jwtSecret;
  if (!secret || secret === PLACEHOLDER_SECRET || secret.length < 32) {
    throw new Error(
      'JWT_SECRET in server/.env is missing, still the example value, or shorter than 32 characters. ' +
        'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(64).toString(\'hex\'))"'
    );
  }
}
