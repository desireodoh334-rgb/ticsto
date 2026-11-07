import { User } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../utils/password.js';
import { SESSION_COOKIE, sessionCookieOptions, signSession } from '../utils/token.js';
import { publicUser } from '../utils/publicUser.js';
import { sendVerificationEmail, verifyEmailToken } from '../services/emailVerification.js';

const EMAIL_TAKEN = 'An account with this email already exists. Try signing in instead.';

function startSession(res, user) {
  const { token, expiresAt } = signSession(user.id, user.sessionVersion);
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
}

// Everyone registers as a buyer. A user becomes a seller when an admin approves
// their shop (step 3); admins are created with `npm run create-admin`.
export async function register(req, res) {
  const { name, email, password, country, phone } = req.body;

  if (await User.exists({ email })) {
    throw new HttpError(409, EMAIL_TAKEN, { email: EMAIL_TAKEN });
  }

  let user;
  try {
    user = await User.create({
      name,
      email,
      passwordHash: await hashPassword(password),
      country,
      phone: phone || undefined,
      role: 'buyer',
    });
  } catch (err) {
    // Two sign-ups with the same email at the same moment
    if (err.code === 11000) throw new HttpError(409, EMAIL_TAKEN, { email: EMAIL_TAKEN });
    throw err;
  }

  startSession(res, user);
  res.status(201).json({ user: publicUser(user) });
}

export async function login(req, res) {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select('+passwordHash');

  // Always run the hash check so response time doesn't reveal whether the email exists.
  const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) throw new HttpError(401, 'Email or password is incorrect.');
  if (!user.isActive) throw new HttpError(403, 'This account has been disabled. Please contact TICSTO support.');

  startSession(res, user);
  res.json({ user: publicUser(user) });
}

export function logout(_req, res) {
  res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
  res.status(204).end();
}

export function me(req, res) {
  res.json({ user: publicUser(req.user) });
}

export async function updateMe(req, res) {
  const { name, country, phone } = req.body;
  if (name !== undefined) req.user.name = name;
  if (country !== undefined) req.user.country = country;
  if (phone !== undefined) req.user.phone = phone || undefined;
  await req.user.save();
  res.json({ user: publicUser(req.user) });
}

// Sends (or sends again) the email verification link to the signed-in user.
export async function sendVerification(req, res) {
  const result = await sendVerificationEmail(req.user, req.app.locals.mailer);
  res.json({ ...result, email: req.user.email });
}

// Opens a verification link. Works without being signed in.
export async function verifyEmail(req, res) {
  const user = await verifyEmailToken(req.body?.token);
  res.json({ verified: true, email: user.email });
}
