import mongoose from 'mongoose';
import { addressSchema } from './shared.js';
import { decryptString, encryptString } from '../utils/encryption.js';

// Private details a seller submits for approval. Kept apart from Shop so public
// shop queries can never return them. Only the owner (limited view) and admins
// read this collection; the document files themselves are admin-only.

export const DOCUMENT_KINDS = ['government_id', 'business_registration'];

const documentSchema = new mongoose.Schema({
  kind: { type: String, enum: DOCUMENT_KINDS, required: true },
  storageKey: { type: String, required: true }, // services/privateStorage.js
  mimeType: { type: String, required: true }, // detected from the file's bytes
  size: { type: Number, required: true },
  sha256: { type: String, required: true },
  uploadedAt: { type: Date, default: Date.now },
});

// The seller's address. The name on it is the legal name, which is kept
// encrypted (legalNameEncrypted), so the address doesn't repeat it.
const verificationAddressSchema = addressSchema.clone();
verificationAddressSchema.path('fullName').required(false);

const shopVerificationSchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, unique: true },
    // The legal name on the seller's ID, AES-256-GCM encrypted like the
    // documents and the account number (utils/encryption.js). Read it with
    // legalNameOf(); only the server and admins ever see it.
    legalNameEncrypted: { type: String, required: true },
    // Plain-text legal name from before encryption. Encrypted on save and by a
    // migration at server start (src/migrations), then removed.
    legalName: { type: String, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true },
    // SMS code check (services/phoneVerification.js), only required when
    // PHONE_VERIFICATION=on. A new number starts unverified.
    phoneVerified: { type: Boolean, default: false },
    phoneVerifiedAt: Date,
    phoneCode: {
      hash: { type: String, select: false },
      expiresAt: Date,
      attempts: { type: Number, default: 0 },
      sentAt: Date,
    },
    address: { type: verificationAddressSchema, required: true },
    documents: [documentSchema],
    // Full payout account number, AES-256-GCM encrypted (utils/encryption.js).
    // Used in step 8 to create the Flutterwave beneficiary.
    payoutAccountNumberEncrypted: { type: String, required: true },
    // secretHash('payout-account', number): finds shops sharing an account
    // (self-referral check) without decrypting anything.
    payoutAccountHash: { type: String, index: true },
  },
  { timestamps: true }
);

// A plain legal name given on create/save is encrypted before it's stored.
shopVerificationSchema.pre('validate', function () {
  if (this.legalName) {
    this.legalNameEncrypted = encryptString(this.legalName.trim());
    this.legalName = undefined;
  }
  if (this.address?.fullName) this.address.fullName = undefined;
});

// The legal name on the ID, decrypted (or a not-yet-migrated plain one).
export function legalNameOf(verification) {
  if (verification?.legalNameEncrypted) return decryptString(verification.legalNameEncrypted);
  return verification?.legalName ?? '';
}

export const ShopVerification = mongoose.model('ShopVerification', shopVerificationSchema);
