import mongoose from 'mongoose';
import { cents, currencyCode } from './shared.js';

// Double-entry ledger: every money movement is written as entries sharing a
// transactionId, and for each transactionId total debits must equal total credits.
// Entries are append-only — corrections are new entries, never edits.
// Amounts are in the order's charge currency (minor units, e.g. kobo), at the
// rate locked at checkout. transactionIds are deterministic (e.g.
// "payment:<orderId>"), and a unique index makes recording the same movement
// twice impossible. Written by services/ledger.js only.

export const LEDGER_ACCOUNTS = [
  'buyer_payments', // money received from buyers via Flutterwave
  'escrow', // held on behalf of sellers until release
  'seller_payable', // released, waiting to be paid out
  'payout_in_transit', // sent to Flutterwave, not yet confirmed
  'seller_paid', // confirmed paid to sellers (money out of TICSTO's Flutterwave balance)
  'platform_revenue', // TICSTO commission
  'processor_fees', // Flutterwave fees
  'referral_expense', // referral credits, paid out of TICSTO's commission
  'referral_payable', // credited to referrers, not yet paid out
  'fx_adjustments', // unused: the rate is locked at checkout, so TICSTO has no FX difference (decision 6.1)
  'refund_payable', // refund decided, owed back to the buyer
  'refunds', // refunds sent to buyers (money out of TICSTO's Flutterwave balance)
];

export const LEDGER_ENTRY_TYPES = [
  'payment_received',
  'escrow_hold',
  'commission',
  'processor_fee',
  'escrow_release',
  'payout_sent',
  'payout_paid',
  'payout_failed',
  'transfer_fee',
  'refund',
  'refund_sent',
  'referral_credit',
  'referral_reversal',
  'referral_recovery',
  'unmatched_payment',
  'fx_adjustment',
  'manual_adjustment',
];

const ledgerEntrySchema = new mongoose.Schema(
  {
    transactionId: { type: String, required: true },
    type: { type: String, enum: LEDGER_ENTRY_TYPES, required: true },
    account: { type: String, enum: LEDGER_ACCOUNTS, required: true },
    direction: { type: String, enum: ['debit', 'credit'], required: true },
    amountMinor: cents({ required: true, min: 1 }),
    currency: currencyCode({ required: true }),

    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop' },
    payout: { type: mongoose.Schema.Types.ObjectId, ref: 'Payout' },
    dispute: { type: mongoose.Schema.Types.ObjectId, ref: 'Dispute' },

    // External reference, e.g. Flutterwave tx id or transfer id
    externalRef: String,
    description: String,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

ledgerEntrySchema.index({ transactionId: 1, account: 1, direction: 1 }, { unique: true });
ledgerEntrySchema.index({ order: 1, createdAt: 1 });
ledgerEntrySchema.index({ shop: 1, createdAt: 1 });
ledgerEntrySchema.index({ account: 1, createdAt: 1 });

function rejectMutation() {
  throw new Error('Ledger entries are append-only');
}

ledgerEntrySchema.pre('save', function () {
  if (!this.isNew) rejectMutation();
});
for (const op of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
]) {
  ledgerEntrySchema.pre(op, rejectMutation);
}

export const LedgerEntry = mongoose.model('LedgerEntry', ledgerEntrySchema);
