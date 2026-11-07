import { env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';

// Flutterwave API client (v3), TEST MODE ONLY. Every call re-checks that the
// secret key is a test key, on top of the startup check.
//   getRate(from, to)          -> how many `from` units buy one `to` unit
//   createPayment(payload)     -> hosted checkout link (redirect flow)
//   verifyTransaction(id)      -> the transaction as Flutterwave records it
//   getBanks / resolveAccount / createTransfer / getTransfer / findTransferByReference -> seller payouts
// Tests pass their own client to createApp({ flutterwave }).

const API = 'https://api.flutterwave.com/v3';

export const NOT_CONFIGURED_MESSAGE = 'Payments aren’t available yet because TICSTO’s payment provider isn’t set up. Please try again later.';

function secretKey() {
  const key = env.flutterwave.secretKey;
  if (!key) {
    console.error('[payments] FLW_SECRET_KEY is not set in server/.env');
    throw new HttpError(503, NOT_CONFIGURED_MESSAGE);
  }
  if (!key.startsWith('FLWSECK_TEST-')) throw new Error('Refusing to call Flutterwave with a key that is not a test key');
  return key;
}

async function call(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${secretKey()}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error(`[payments] Could not reach Flutterwave (${path}): ${err.message}`);
    // No answer: the request may or may not have reached Flutterwave.
    throw Object.assign(new HttpError(502, 'We couldn’t reach the payment provider. Please try again.'), { noResponse: true });
  }
  const data = await res.json().catch(() => null);
  if (!data) {
    console.error(`[payments] Flutterwave ${method} ${path}: unreadable response (${res.status})`);
    throw Object.assign(new HttpError(502, 'The payment provider didn’t answer clearly. Please try again.'), { noResponse: true });
  }
  if (!res.ok || data.status !== 'success') {
    console.error(`[payments] Flutterwave ${method} ${path} failed (${res.status}): ${data.message ?? 'unknown error'}`);
    // A 4xx (or a 200 saying "error") is a clear refusal: nothing was done.
    // A 5xx is not: the request may still have been carried out.
    const refused = res.status < 500;
    throw Object.assign(new HttpError(502, 'The payment provider didn’t accept the request. Please try again.'), { refused, noResponse: !refused, providerMessage: data.message });
  }
  return data.data;
}

const transferView = (d) => ({ id: String(d.id), status: d.status, fee: d.fee, reference: d.reference, amount: d.amount, currency: d.currency, message: d.complete_message });

export const flutterwaveClient = {
  async getRate(from, to) {
    // "How much `from` is needed to send `amount` of `to`", e.g. NGN for US$100.
    // `amount` is in the destination currency; data.rate is `to` per 1 `from`
    // (e.g. 0.000694 USD per NGN), so `from` per `to` is source / destination.
    const d = await call(`/transfers/rates?amount=100&destination_currency=${to}&source_currency=${from}`);
    const rate = d?.source?.amount && d?.destination?.amount ? d.source.amount / d.destination.amount : d?.rate > 0 ? 1 / d.rate : NaN;
    return Number(rate);
  },

  async createPayment(payload) {
    const d = await call('/payments', { method: 'POST', body: payload });
    return { link: d.link };
  },

  async verifyTransaction(id) {
    return call(`/transactions/${encodeURIComponent(id)}/verify`);
  },

  // Banks Flutterwave can pay into: [{ code, name }]
  async getBanks(country) {
    const list = await call(`/banks/${encodeURIComponent(country)}`);
    return (Array.isArray(list) ? list : []).map((b) => ({ code: String(b.code), name: String(b.name) }));
  },

  // The name a bank has for an account: { accountName }
  async resolveAccount({ accountNumber, bankCode }) {
    const d = await call('/accounts/resolve', { method: 'POST', body: { account_number: accountNumber, account_bank: bankCode } });
    return { accountName: d?.account_name ?? '' };
  },

  // Starts a transfer. Returns { id, status, fee }.
  async createTransfer(payload) {
    const d = await call('/transfers', { method: 'POST', body: payload });
    return { id: String(d.id), status: d.status, fee: d.fee };
  },

  // A transfer as Flutterwave has it: { id, status, fee, reference, amount, currency, message }
  async getTransfer(id) {
    return transferView(await call(`/transfers/${encodeURIComponent(id)}`));
  },

  // The transfer made with our reference, or null. Used when sending was
  // interrupted before TICSTO saved Flutterwave's answer. Looks through the
  // most recent transfers (newest first), which is where an interrupted one is.
  async findTransferByReference(reference) {
    for (let page = 1; page <= 5; page++) {
      const list = await call(`/transfers?page=${page}`);
      if (!Array.isArray(list) || !list.length) return null;
      const found = list.find((t) => t.reference === reference);
      if (found) return transferView(found);
    }
    return null;
  },
};
