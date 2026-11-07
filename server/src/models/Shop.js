import mongoose from 'mongoose';
import { countryCode, currencyCode } from './shared.js';

export const SHOP_STATUSES = ['pending', 'approved', 'rejected', 'suspended'];
export const PAYOUT_METHODS = ['bank', 'mobile_money'];

const payoutDetailsSchema = new mongoose.Schema(
  {
    currency: currencyCode({ required: true }),
    method: { type: String, enum: PAYOUT_METHODS, required: true },
    accountName: { type: String, trim: true },
    // Bank name or mobile money network, for display only
    provider: { type: String, trim: true },
    // Only the last 4 digits live here. The full number is encrypted in
    // ShopVerification until step 8 registers it with Flutterwave.
    accountLast4: { type: String, trim: true, match: /^\d{4}$/ },
    flutterwaveBeneficiaryId: { type: String, trim: true },
    // Flutterwave bank code from the bank list (decision 8.2). Missing for
    // sellers who typed a bank name before step 8: they pick from the list once.
    bankCode: { type: String, trim: true },
    // Payout account checks (decision 8.6):
    //   unverified   new account: approved before the first payout if the names match
    //   verified     Flutterwave's account name matches the seller, or an admin approved it
    //   name_mismatch Flutterwave's name doesn't match: held for admin review
    //   changed      the seller changed the account: held until an admin approves it
    review: {
      status: { type: String, enum: ['unverified', 'verified', 'name_mismatch', 'changed'], default: 'unverified' },
      resolvedName: String, // the name Flutterwave has for the account
      // How that name compares with the legal name on the seller's verified ID
      // (utils/nameMatch.js). Admins only; anything but match needs a reason to approve.
      // unchecked = no name came back from the bank; never treated as a match.
      nameMatch: { type: String, enum: ['match', 'partial', 'mismatch', 'unchecked'] },
      checkedAt: Date,
      approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      approvedAt: Date,
    },
  },
  { _id: false }
);

const shopSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, trim: true, maxlength: 2000 },
    logo: { type: String, trim: true },
    banner: { type: String, trim: true },
    country: countryCode({ required: true }),

    // Seller approval happens here: creating a shop is the seller application.
    status: { type: String, enum: SHOP_STATUSES, default: 'pending', index: true },
    submittedAt: Date,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    rejectionReason: { type: String, trim: true },
    suspendedAt: Date,
    suspendReason: { type: String, trim: true }, // admins only

    payout: payoutDetailsSchema,

    // One flat shipping fee per order from this shop, in US cents.
    // null = not set yet; buyers can't check out from the shop until it is.
    shippingFeeUsdCents: { type: Number, min: 0, default: null, validate: { validator: (v) => v === null || Number.isInteger(v), message: 'Shipping fee must be whole cents' } },

    // Code other sellers enter when they apply (referral program). Given to a
    // shop when it is approved.
    referralCode: { type: String, trim: true, uppercase: true, unique: true, sparse: true },

    // null = use the category rate, then the default in config/business.js
    commissionRateOverride: { type: Number, min: 0, max: 1, default: null },

    // An admin waived the new-seller escrow hold for this shop (with a reason,
    // also in the admin action log).
    newSellerHoldWaived: {
      at: Date,
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      reason: { type: String, trim: true, maxlength: 1000 },
    },

    ratingAvg: { type: Number, min: 0, max: 5, default: 0 },
    ratingCount: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true }
);

shopSchema.index({ reviewedAt: 1 }); // admin dashboard: new sellers
shopSchema.index({ 'payout.review.status': 1 }); // payout accounts to review

export const Shop = mongoose.model('Shop', shopSchema);
