import mongoose from 'mongoose';
import { addressSchema } from './shared.js';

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

const shopVerificationSchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, unique: true },
    legalName: { type: String, required: true, trim: true, maxlength: 120 },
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
    address: { type: addressSchema, required: true },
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

export const ShopVerification = mongoose.model('ShopVerification', shopVerificationSchema);
