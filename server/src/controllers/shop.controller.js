import { createHash } from 'node:crypto';
import { business, PAYOUT_CURRENCIES } from '../config/business.js';
import { Shop, ShopVerification } from '../models/index.js';
import { putPrivate, removePrivate } from '../services/privateStorage.js';
import { encryptString } from '../utils/encryption.js';
import { detectFileType } from '../utils/fileType.js';
import { HttpError } from '../utils/HttpError.js';
import { slugify } from '../utils/slugify.js';

// Which document types each upload field accepts.
const UPLOADS = {
  governmentId: { kind: 'government_id', required: true, types: ['image/jpeg', 'image/png', 'image/webp'], label: 'a JPEG, PNG or WebP photo' },
  businessRegistration: { kind: 'business_registration', required: false, types: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], label: 'a JPEG, PNG, WebP or PDF file' },
};

// Fields safe to show anyone. Everything else on Shop stays server-side.
export function publicShop(shop) {
  return {
    name: shop.name,
    slug: shop.slug,
    description: shop.description ?? '',
    country: shop.country,
    shippingFeeUsdCents: shop.shippingFeeUsdCents ?? null,
    ratingAvg: shop.ratingAvg,
    ratingCount: shop.ratingCount,
    createdAt: shop.createdAt,
  };
}

// What the owner sees about their own shop and application. Document files and
// the full account number are never included.
function ownerView(shop, verification) {
  return {
    id: shop.id,
    ...publicShop(shop),
    status: shop.status,
    submittedAt: shop.submittedAt,
    reviewedAt: shop.reviewedAt,
    rejectionReason: shop.status === 'rejected' ? shop.rejectionReason : undefined,
    payout: shop.payout && {
      currency: shop.payout.currency,
      method: shop.payout.method,
      provider: shop.payout.provider,
      accountName: shop.payout.accountName,
      accountLast4: shop.payout.accountLast4,
    },
    application: verification && {
      legalName: verification.legalName,
      phone: verification.phone,
      address: verification.address,
      documents: verification.documents.map((d) => ({ kind: d.kind, uploadedAt: d.uploadedAt })),
    },
  };
}

// Paths under /api/shops/ that a shop slug must not take.
const RESERVED_SLUGS = new Set(['meta', 'mine', 'application', 'new', 'admin']);

async function uniqueSlug(name, excludeShopId) {
  let base = slugify(name) || 'shop';
  if (RESERVED_SLUGS.has(base)) base = `${base}-shop`;
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    if (!(await Shop.exists({ slug, _id: { $ne: excludeShopId } }))) return slug;
  }
  throw new HttpError(409, 'Please choose a different business name.', { shopName: 'This name is taken. Try another.' });
}

// Checks uploaded files by their real content and stores them encrypted.
// Returns the stored documents, or throws with per-field messages.
async function storeUploads(files, { requireAll }) {
  const fields = {};
  const accepted = [];
  for (const [field, rule] of Object.entries(UPLOADS)) {
    const file = files?.[field]?.[0];
    if (!file) {
      if (rule.required && requireAll) fields[field] = 'Upload a photo of your government ID.';
      continue;
    }
    const type = detectFileType(file.buffer);
    if (!type || !rule.types.includes(type.mime)) {
      fields[field] = `Upload ${rule.label}.`;
      continue;
    }
    accepted.push({ rule, file, type });
  }
  if (Object.keys(fields).length) throw new HttpError(400, 'Please check the highlighted fields.', fields);

  const stored = [];
  try {
    for (const { rule, file, type } of accepted) {
      stored.push({
        kind: rule.kind,
        storageKey: await putPrivate(file.buffer),
        mimeType: type.mime,
        size: file.size,
        sha256: createHash('sha256').update(file.buffer).digest('hex'),
      });
    }
  } catch (err) {
    await Promise.all(stored.map((d) => removePrivate(d.storageKey)));
    throw err;
  }
  return stored;
}

export function getMeta(_req, res) {
  res.json({
    sellerCountries: business.sellerCountries.map((code) => ({ code, currency: PAYOUT_CURRENCIES[code] })),
  });
}

export async function getMyShop(req, res) {
  const shop = await Shop.findOne({ owner: req.user.id });
  if (!shop) return res.json({ shop: null });
  const verification = await ShopVerification.findOne({ shop: shop.id });
  res.json({ shop: ownerView(shop, verification) });
}

// Creates the seller application, or resubmits it after a rejection.
export async function submitApplication(req, res) {
  if (req.user.role === 'admin') throw new HttpError(403, 'Admin accounts can’t open a shop. Use a separate account to sell.');

  const existing = await Shop.findOne({ owner: req.user.id });
  if (existing?.status === 'pending') throw new HttpError(409, 'Your application is already being reviewed.');
  if (existing && existing.status !== 'rejected') throw new HttpError(409, 'You already have a shop.');

  const data = req.body;
  const previous = existing ? await ShopVerification.findOne({ shop: existing.id }) : null;
  // A resubmission may keep the files it already sent.
  const newDocs = await storeUploads(req.files, { requireAll: !previous });

  const replacedKinds = new Set(newDocs.map((d) => d.kind));
  const keptDocs = (previous?.documents ?? []).filter((d) => !replacedKinds.has(d.kind)).map((d) => d.toObject());
  const replacedDocs = (previous?.documents ?? []).filter((d) => replacedKinds.has(d.kind));

  const shopFields = {
    name: data.shopName,
    description: data.description || undefined,
    country: data.country,
    status: 'pending',
    submittedAt: new Date(),
    rejectionReason: undefined,
    reviewedBy: undefined,
    reviewedAt: undefined,
    payout: {
      currency: PAYOUT_CURRENCIES[data.country],
      method: data.payoutMethod,
      provider: data.payoutProvider,
      accountName: data.payoutAccountName,
      accountLast4: data.payoutAccountNumber.slice(-4),
    },
  };
  const verificationFields = {
    legalName: data.legalName,
    phone: data.phone,
    address: {
      fullName: data.legalName,
      phone: data.phone,
      line1: data.addressLine1,
      line2: data.addressLine2 || undefined,
      city: data.city,
      region: data.region,
      postalCode: data.postalCode || undefined,
      country: data.country,
    },
    documents: [...keptDocs, ...newDocs],
    payoutAccountNumberEncrypted: encryptString(data.payoutAccountNumber),
  };

  let shop;
  try {
    shop = existing ?? new Shop({ owner: req.user.id });
    shop.set({ ...shopFields, slug: await uniqueSlug(data.shopName, shop._id) });
    await shop.save();
    await ShopVerification.findOneAndUpdate({ shop: shop.id }, { ...verificationFields, shop: shop.id }, { upsert: true, runValidators: true });
  } catch (err) {
    await Promise.all(newDocs.map((d) => removePrivate(d.storageKey)));
    if (err.code === 11000) {
      throw new HttpError(409, 'Please choose a different business name.', { shopName: 'This name is taken. Try another.' });
    }
    throw err;
  }

  // Replaced files aren't needed any more; don't keep extra copies of IDs.
  await Promise.all(replacedDocs.map((d) => removePrivate(d.storageKey)));

  const verification = await ShopVerification.findOne({ shop: shop.id });
  res.status(existing ? 200 : 201).json({ shop: ownerView(shop, verification) });
}

export async function getPublicShopBySlug(req, res) {
  const shop = await Shop.findOne({ slug: String(req.params.slug).toLowerCase(), status: 'approved' });
  if (!shop) throw new HttpError(404, 'We couldn’t find that shop.');
  res.json({ shop: publicShop(shop) });
}

// Sellers set one flat shipping fee for their shop.
export async function updateShipping(req, res) {
  req.shop.shippingFeeUsdCents = req.body.shippingFee;
  await req.shop.save();
  const verification = await ShopVerification.findOne({ shop: req.shop.id });
  res.json({ shop: ownerView(req.shop, verification) });
}
