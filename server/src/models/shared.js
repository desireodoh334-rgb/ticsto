import mongoose from 'mongoose';

// Money is always stored as whole minor units (cents) to avoid float rounding.
export const cents = (extra = {}) => ({
  type: Number,
  min: 0,
  validate: { validator: Number.isInteger, message: '{PATH} must be a whole number of cents' },
  ...extra,
});

export const currencyCode = (extra = {}) => ({
  type: String,
  uppercase: true,
  trim: true,
  match: [/^[A-Z]{3}$/, '{PATH} must be a 3-letter ISO 4217 code'],
  ...extra,
});

export const countryCode = (extra = {}) => ({
  type: String,
  uppercase: true,
  trim: true,
  match: [/^[A-Z]{2}$/, '{PATH} must be a 2-letter ISO 3166 code'],
  ...extra,
});

export const addressSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true },
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    line1: { type: String, required: true, trim: true },
    line2: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    region: { type: String, trim: true },
    postalCode: { type: String, trim: true },
    country: countryCode({ required: true }),
  },
  { _id: true }
);

export const imageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true },
    alt: { type: String, trim: true },
    // Image store id (Cloudinary public_id), used to delete the file.
    publicId: { type: String, trim: true },
  },
  { _id: false }
);
