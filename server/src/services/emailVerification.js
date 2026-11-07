import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { User } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { secretHash } from '../utils/secretHash.js';

// Email verification links: <user id>.<random>, valid for 24 hours, used once.
// Only a keyed hash of the token is stored (utils/secretHash.js), so a copy of
// the database can't be turned into working links. Sending a new link
// replaces the old one. Sellers must verify before applying (shop.controller).
export const LINK_HOURS = 24;
const hash = (token) => secretHash('email-verification', token);

export async function sendVerificationEmail(user, mailer, now = new Date()) {
  if (user.emailVerified) return { alreadyVerified: true };
  const token = `${user._id}.${randomBytes(32).toString('base64url')}`;
  await User.updateOne(
    { _id: user._id },
    { $set: { emailVerification: { tokenHash: hash(token), expiresAt: new Date(now.getTime() + LINK_HOURS * 3600_000), sentAt: now } } }
  );
  const link = `${env.clientUrl}/verify-email?token=${encodeURIComponent(token)}`;
  await mailer.send({
    to: user.email,
    subject: 'Confirm your email address for TICSTO',
    text: `Hello ${user.name},\n\nConfirm your email address by opening this link:\n${link}\n\nThe link works once and expires in ${LINK_HOURS} hours. If you didn't ask for this, you can ignore this email.\n\nTICSTO`,
  });
  return { sent: true };
}

const invalid = () => new HttpError(400, 'This link isn’t valid or has already been used. Sign in and send a new one.');

export async function verifyEmailToken(token, now = new Date()) {
  const userId = String(token ?? '').split('.')[0];
  if (!mongoose.isValidObjectId(userId)) throw invalid();
  const user = await User.findOneAndUpdate(
    { _id: userId, 'emailVerification.tokenHash': hash(token), 'emailVerification.expiresAt': { $gt: now } },
    { $set: { emailVerified: true, emailVerifiedAt: now }, $unset: { emailVerification: 1 } },
    { returnDocument: 'after' }
  );
  if (user) return user;
  // Why it failed: expired, or wrong / already used.
  const expired = await User.exists({ _id: userId, 'emailVerification.tokenHash': hash(token) });
  if (expired) throw new HttpError(400, 'This link has expired. Sign in and send a new one.');
  throw invalid();
}
