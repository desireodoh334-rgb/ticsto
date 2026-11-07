import { randomBytes } from 'node:crypto';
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

// Each failure has its own message and code, so the page never shows a
// generic "check the fields" error for a link.
export const LINK_ERRORS = {
  link_invalid: 'This link isn’t valid. It may be incomplete or changed: open the whole link from the email, or send a new one from the seller page.',
  link_expired: 'This link has expired. Links work for 24 hours: send a new one from the seller page.',
  link_used: 'This link has already been used.',
};
const linkError = (code) => new HttpError(400, LINK_ERRORS[code], undefined, { code });

// <24-hex user id>.<base64url secret>. Copy-and-paste leftovers are forgiven:
// spaces or line breaks inside (a link wrapped in a terminal), surrounding
// quotes or brackets, trailing punctuation, or the token still URL-encoded.
const TOKEN = /^([0-9a-f]{24})\.([A-Za-z0-9_-]{20,128})$/;

export function parseVerificationToken(raw) {
  if (typeof raw !== 'string' || raw.length > 2000) return null;
  let t = raw;
  if (/%[0-9a-f]{2}/i.test(t)) {
    try {
      t = decodeURIComponent(t);
    } catch {
      return null;
    }
  }
  t = t.replace(/\s+/g, '').replace(/^["'<(\[]+/, '').replace(/[.,;:!?"'>)\]]+$/, '');
  const m = TOKEN.exec(t);
  return m ? { token: t, userId: m[1] } : null;
}

export async function verifyEmailToken(raw, now = new Date()) {
  const parsed = parseVerificationToken(raw);
  if (!parsed) throw linkError('link_invalid');
  const { token, userId } = parsed;
  const h = hash(token);
  const user = await User.findOneAndUpdate(
    { _id: userId, 'emailVerification.tokenHash': h, 'emailVerification.expiresAt': { $gt: now } },
    // The used token's hash is kept, so opening the link again says "already used".
    { $set: { emailVerified: true, emailVerifiedAt: now, emailVerification: { usedTokenHash: h, usedAt: now } } },
    { returnDocument: 'after' }
  );
  if (user) return user;
  // Why it failed: expired, already used, or not a link we sent (changed, or replaced by a newer one).
  const current = await User.findById(userId).select('+emailVerification.tokenHash +emailVerification.usedTokenHash');
  if (current?.emailVerification?.tokenHash === h) throw linkError('link_expired');
  if (current?.emailVerification?.usedTokenHash === h) throw linkError('link_used');
  throw linkError('link_invalid');
}
