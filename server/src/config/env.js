import 'dotenv/config';

export const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/ticsto',
  jwtSecret: process.env.JWT_SECRET,
  flutterwave: {
    publicKey: process.env.FLW_PUBLIC_KEY,
    secretKey: process.env.FLW_SECRET_KEY,
    encryptionKey: process.env.FLW_ENCRYPTION_KEY,
    webhookHash: process.env.FLW_WEBHOOK_HASH,
  },
});
