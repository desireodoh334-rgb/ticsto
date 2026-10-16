import { createHash } from 'node:crypto';
import { env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';

// Public product images, stored on Cloudinary.
// An image store has two functions:
//   upload(buffer, { mimeType }) -> { url, publicId }
//   remove(publicId)
// Tests pass their own store to createApp({ imageStore }).

const REQUIRED = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
const FOLDER = 'ticsto/products';

export function missingCloudinaryVars() {
  return REQUIRED.filter((name) => !env.cloudinary[name]);
}

// Cloudinary signature: the params sorted by name, joined as a=1&b=2, then the
// API secret appended, SHA-1 hex.
export function signParams(params, apiSecret) {
  const toSign = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return createHash('sha1').update(toSign + apiSecret).digest('hex');
}

function notConfigured() {
  const missing = missingCloudinaryVars();
  console.error(`[images] Upload refused: ${missing.join(', ')} not set in server/.env`);
  return new HttpError(503, 'Photo uploads aren’t available yet because TICSTO’s image storage isn’t set up. Please try again later.');
}

async function call(path, fields) {
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: apiKey, CLOUDINARY_API_SECRET: secret } = env.cloudinary;
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { ...fields.signed, timestamp };
  const form = new FormData();
  for (const [k, v] of Object.entries(params)) form.append(k, String(v));
  form.append('api_key', apiKey);
  form.append('signature', signParams(params, secret));
  if (fields.file) form.append('file', fields.file);

  let res;
  try {
    res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/${path}`, { method: 'POST', body: form });
  } catch (err) {
    console.error(`[images] Could not reach Cloudinary: ${err.message}`);
    throw new HttpError(502, 'We couldn’t save the photo. Please try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`[images] Cloudinary ${path} failed (${res.status}): ${data?.error?.message ?? 'unknown error'}`);
    throw new HttpError(502, 'We couldn’t save the photo. Please try again.');
  }
  return data;
}

export const cloudinaryStore = {
  async upload(buffer, { mimeType }) {
    if (missingCloudinaryVars().length) throw notConfigured();
    const data = await call('upload', { signed: { folder: FOLDER }, file: new Blob([buffer], { type: mimeType }) });
    return { url: data.secure_url, publicId: data.public_id };
  },

  async remove(publicId) {
    if (missingCloudinaryVars().length) throw notConfigured();
    await call('destroy', { signed: { public_id: publicId, invalidate: 'true' } });
  },
};
