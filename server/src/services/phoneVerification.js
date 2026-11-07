import { randomInt, timingSafeEqual } from 'node:crypto';
import { ShopVerification } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { secretHash } from '../utils/secretHash.js';

// SMS codes for a seller's phone number, used only when PHONE_VERIFICATION=on:
// 6 digits, valid 10 minutes, 5 tries. Sending is rate limited in the route.
// Only a keyed hash of the code is stored.
export const CODE_MINUTES = 10;
export const MAX_TRIES = 5;
const hash = (verificationId, code) => secretHash('phone-code', `${verificationId}:${code}`);

export async function sendPhoneCode(shop, sms, now = new Date()) {
  const verification = await ShopVerification.findOne({ shop: shop._id });
  if (!verification) throw new HttpError(409, 'Your shop has no application details yet.');
  if (verification.phoneVerified) return { alreadyVerified: true };
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await ShopVerification.updateOne(
    { _id: verification._id },
    { $set: { phoneCode: { hash: hash(verification._id, code), expiresAt: new Date(now.getTime() + CODE_MINUTES * 60_000), attempts: 0, sentAt: now } } }
  );
  await sms.send({ to: verification.phone, text: `Your TICSTO code is ${code}. It expires in ${CODE_MINUTES} minutes.` });
  return { sent: true };
}

export async function checkPhoneCode(shop, code, now = new Date()) {
  const verification = await ShopVerification.findOne({ shop: shop._id }).select('+phoneCode.hash');
  if (!verification) throw new HttpError(409, 'Your shop has no application details yet.');
  if (verification.phoneVerified) return verification;
  const pending = verification.phoneCode;
  if (!pending?.hash) throw new HttpError(409, 'Send a code to your phone first.');
  if (pending.expiresAt <= now) throw new HttpError(400, 'This code has expired. Send a new one.', { code: 'This code has expired. Send a new one.' });
  if (pending.attempts >= MAX_TRIES) throw new HttpError(429, 'Too many wrong codes. Send a new one.');

  // Count the try first, so parallel guesses can't get more than 5.
  const counted = await ShopVerification.findOneAndUpdate(
    { _id: verification._id, 'phoneCode.hash': pending.hash, 'phoneCode.attempts': { $lt: MAX_TRIES } },
    { $inc: { 'phoneCode.attempts': 1 } },
    { returnDocument: 'after' }
  );
  if (!counted) throw new HttpError(429, 'Too many wrong codes. Send a new one.');
  const a = Buffer.from(pending.hash);
  const b = Buffer.from(hash(verification._id, String(code)));
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    const left = MAX_TRIES - counted.phoneCode.attempts;
    throw new HttpError(400, 'Please check the highlighted fields.', { code: left > 0 ? `That code isn’t right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'That code isn’t right. Send a new one.' });
  }
  return ShopVerification.findOneAndUpdate(
    { _id: verification._id },
    { $set: { phoneVerified: true, phoneVerifiedAt: now }, $unset: { phoneCode: 1 } },
    { returnDocument: 'after' }
  );
}
