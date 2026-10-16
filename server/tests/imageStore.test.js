import './helpers.js';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { env } from '../src/config/env.js';
import { cloudinaryStore, missingCloudinaryVars, signParams } from '../src/services/imageStore.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of Object.keys(env.cloudinary)) env.cloudinary[k] = undefined;
});

test('without Cloudinary keys, uploads fail with a clear message and no network call', async () => {
  globalThis.fetch = () => assert.fail('should not call the network');
  assert.deepEqual(missingCloudinaryVars(), ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']);
  await assert.rejects(cloudinaryStore.upload(Buffer.from('x'), { mimeType: 'image/jpeg' }), (err) => {
    assert.equal(err.status, 503);
    assert.match(err.message, /image storage isn’t set up/);
    return true;
  });
});

test('signs parameters the way Cloudinary documents', () => {
  const expected = createHash('sha1').update('folder=ticsto/products&timestamp=1700000000SECRET').digest('hex');
  assert.equal(signParams({ timestamp: 1700000000, folder: 'ticsto/products' }, 'SECRET'), expected);
});

test('uploads a signed request and returns the secure URL', async () => {
  Object.assign(env.cloudinary, { CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'key123', CLOUDINARY_API_SECRET: 'shh' });
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = { url, form: init.body };
    return new Response(JSON.stringify({ secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/ticsto/products/abc.jpg', public_id: 'ticsto/products/abc' }), { status: 200 });
  };
  const result = await cloudinaryStore.upload(Buffer.from([0xff, 0xd8, 0xff]), { mimeType: 'image/jpeg' });
  assert.deepEqual(result, { url: 'https://res.cloudinary.com/demo/image/upload/v1/ticsto/products/abc.jpg', publicId: 'ticsto/products/abc' });
  assert.equal(sent.url, 'https://api.cloudinary.com/v1_1/demo/image/upload');
  assert.equal(sent.form.get('api_key'), 'key123');
  assert.equal(sent.form.get('folder'), 'ticsto/products');
  assert.equal(sent.form.get('signature'), signParams({ folder: 'ticsto/products', timestamp: sent.form.get('timestamp') }, 'shh'));
  assert.ok(!JSON.stringify([...sent.form.keys()]).includes('api_secret'), 'secret is never sent');
});

test('a Cloudinary error becomes a friendly 502', async () => {
  Object.assign(env.cloudinary, { CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'key', CLOUDINARY_API_SECRET: 'bad' });
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Invalid Signature' } }), { status: 401 });
  await assert.rejects(cloudinaryStore.upload(Buffer.from('x'), { mimeType: 'image/png' }), (err) => err.status === 502);
});
