import mongoose from 'mongoose';
import { addressSchema, countryCode, currencyCode } from './shared.js';

export const USER_ROLES = ['buyer', 'seller', 'admin'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    phone: { type: String, trim: true },
    country: countryCode(),
    preferredCurrency: currencyCode({ default: 'USD' }),

    // Sellers can also buy. A user becomes 'seller' when an admin approves their Shop.
    role: { type: String, enum: USER_ROLES, default: 'buyer' },

    addresses: [addressSchema],
    emailVerified: { type: Boolean, default: false },
    emailVerifiedAt: Date,
    // The one verification link currently valid (services/emailVerification.js):
    // only a keyed hash of the token is stored, never the token itself.
    emailVerification: {
      tokenHash: { type: String, select: false },
      expiresAt: Date,
      sentAt: Date,
      // The link that was used, so opening it again can say "already used"
      usedTokenHash: { type: String, select: false },
      usedAt: Date,
    },
    isActive: { type: Boolean, default: true },

    // Sign-in tokens carry this number; raising it signs the user out
    // everywhere (e.g. after `npm run reset-password`).
    sessionVersion: { type: Number, default: 0, min: 0 },
    // Set when an admin bans the account (isActive: false); admins only
    bannedAt: Date,
    banReason: { type: String, trim: true },
    passwordChangedAt: Date,
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        return ret;
      },
    },
  }
);

userSchema.index({ createdAt: 1 }); // admin dashboard: new buyers

export const User = mongoose.model('User', userSchema);
