import 'dotenv/config';
import { fileURLToPath } from 'node:url';

const nodeEnv = process.env.NODE_ENV || 'development';

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: Number(process.env.PORT) || 5000,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  // The public site address, for full links in sitemap.xml and the blog's
  // share tags (e.g. https://ticsto.com). Defaults to CLIENT_URL.
  siteUrl: (process.env.SITE_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, ''),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/ticsto',
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  // 32-byte key (base64) that encrypts seller ID documents and payout account numbers.
  dataEncryptionKey: process.env.DATA_ENCRYPTION_KEY,
  // Where private uploads (seller ID documents) are kept. Never served publicly.
  privateUploadDir: process.env.PRIVATE_UPLOAD_DIR || fileURLToPath(new URL('../../private-uploads/', import.meta.url)),
  // Product photos (services/imageStore.js). Uploads fail with a clear
  // message until all three are set.
  cloudinary: {
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
  },
  // Flutterwave, TEST MODE ONLY (assertPaymentConfig refuses live keys).
  // The redirect checkout only needs the secret key; the public and
  // encryption keys are checked if present but not used.
  flutterwave: {
    publicKey: process.env.FLW_PUBLIC_KEY,
    secretKey: process.env.FLW_SECRET_KEY,
    encryptionKey: process.env.FLW_ENCRYPTION_KEY,
    webhookHash: process.env.FLW_WEBHOOK_HASH,
    // TEST MODE ONLY: Flutterwave keeps test transfers PENDING unless the
    // reference ends in _PMCK (succeeds) or _ST_F (fails), optionally with
    // DU_<minutes> for the delay, e.g. _PMCKDU_1. Ignored unless every key is
    // a test key.
    testTransferSuffix: process.env.FLW_TEST_TRANSFER_SUFFIX || undefined,
  },
  // Development/testing only: a fixed NGN-per-US$ rate used instead of
  // Flutterwave's. Refused in production.
  fxManualNgnPerUsd: process.env.FX_MANUAL_NGN_PER_USD,
  // TEST MODE ONLY: NGN per US$1 used when Flutterwave's rate lookup fails and
  // every Flutterwave key is a test key (see allFlutterwaveKeysAreTest).
  testFallbackNgnRate: Number(process.env.TEST_FALLBACK_NGN_RATE || 1500),
  // Seller payouts (Flutterwave Transfers, test mode only). Off unless set to
  // "true": runs can be created and reviewed, but nothing is sent.
  payoutsEnabled: process.env.PAYOUTS_ENABLED === 'true',
  // Email (services/mailer): "console" prints messages in the server terminal
  // (development). resend, brevo and smtp are recognised but not connected yet.
  mail: {
    provider: (process.env.MAIL_PROVIDER || 'console').toLowerCase(),
    from: process.env.MAIL_FROM || 'TICSTO <no-reply@ticsto.local>',
  },
  // Seller phone numbers: collected always; SMS code verification only when
  // PHONE_VERIFICATION=on (services/sms; "console" prints the code).
  phoneVerification: (process.env.PHONE_VERIFICATION || 'off').toLowerCase() === 'on',
  sms: { provider: (process.env.SMS_PROVIDER || 'console').toLowerCase() },
  // Behind a reverse proxy or load balancer (most hosts), the number of proxy
  // hops to trust for the client's IP (usually 1). Without it, rate limits
  // count every visitor as the proxy. Unset = no proxy.
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
});

function parseTrustProxy(raw) {
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') return 1;
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 0 && n <= 10) return n;
  throw new Error(`Invalid TRUST_PROXY: "${raw}" (expected a number of proxy hops, e.g. 1)`);
}

export const TEST_TRANSFER_SUFFIX = /^_(PMCK|ST_F)(DU_\d{1,3})?$/;

// The suffix for test transfer references, or '' (always '' unless every
// Flutterwave key is a test key, so it can never touch a live transfer).
export function testTransferSuffix() {
  const s = env.flutterwave.testTransferSuffix;
  return s && TEST_TRANSFER_SUFFIX.test(s) && allFlutterwaveKeysAreTest() ? s : '';
}

const TEST_PREFIXES = { secretKey: 'FLWSECK_TEST-', publicKey: 'FLWPUBK_TEST-', encryptionKey: 'FLWSECK_TEST' };

// True only when all three Flutterwave keys are set and every one is a test
// key. Gates the test-mode fallback rate, so it can never apply with a live key.
export function allFlutterwaveKeysAreTest() {
  return Object.entries(TEST_PREFIXES).every(([name, prefix]) => {
    const key = env.flutterwave[name];
    return typeof key === 'string' && key.startsWith(prefix);
  });
}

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

// Called at startup: seller documents can't be stored without this key.
export function assertEncryptionConfig() {
  const key = env.dataEncryptionKey ? Buffer.from(env.dataEncryptionKey, 'base64') : null;
  if (!key || key.length !== 32) {
    throw new Error(
      'DATA_ENCRYPTION_KEY in server/.env is missing or not a 32-byte base64 key. ' +
        'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"'
    );
  }
}

// Called at startup. TICSTO only runs against Flutterwave's test mode for now:
// any key that isn't a test key stops the server. Missing keys are allowed
// (payments then answer "not set up yet").
export function assertPaymentConfig() {
  const { publicKey, secretKey, encryptionKey } = env.flutterwave;
  const problems = [];
  if (secretKey && !secretKey.startsWith('FLWSECK_TEST-')) problems.push('FLW_SECRET_KEY is not a test key (must start with FLWSECK_TEST-)');
  if (publicKey && !publicKey.startsWith('FLWPUBK_TEST-')) problems.push('FLW_PUBLIC_KEY is not a test key (must start with FLWPUBK_TEST-)');
  if (encryptionKey && !encryptionKey.startsWith('FLWSECK_TEST')) problems.push('FLW_ENCRYPTION_KEY is not a test key (must start with FLWSECK_TEST)');
  if (env.fxManualNgnPerUsd && env.isProduction) problems.push('FX_MANUAL_NGN_PER_USD must not be set in production');
  if (env.fxManualNgnPerUsd && !(Number(env.fxManualNgnPerUsd) > 0)) problems.push('FX_MANUAL_NGN_PER_USD must be a positive number');
  if (env.flutterwave.testTransferSuffix && !TEST_TRANSFER_SUFFIX.test(env.flutterwave.testTransferSuffix)) {
    problems.push('FLW_TEST_TRANSFER_SUFFIX must be _PMCK or _ST_F, optionally followed by DU_<minutes> (e.g. _PMCKDU_1)');
  }
  if (!(env.testFallbackNgnRate >= 100 && env.testFallbackNgnRate <= 100_000)) problems.push('TEST_FALLBACK_NGN_RATE must be a number between 100 and 100000 (NGN per US$1)');
  if (problems.length) {
    throw new Error(`Refusing to start: ${problems.join('; ')}. TICSTO only uses Flutterwave test mode.`);
  }
}
