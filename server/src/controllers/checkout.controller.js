import { randomBytes, randomUUID } from 'node:crypto';
import { business } from '../config/business.js';
import { Order } from '../models/index.js';
import { publicQuote, quoteCart } from '../services/cart.js';
import { orderAmounts } from '../services/pricing.js';
import { chargeAmounts, chargeCurrencyFor, convertMinor, getRate } from '../services/fx.js';
import { applyTransferStatus } from '../services/payouts.js';
import { checkoutTotals, confirmPayment, startPayment, webhookHashMatches } from '../services/payments.js';
import { releaseReservation, reservationExpiry, returnStock, StockError, takeStock } from '../services/stock.js';
import { HttpError } from '../utils/HttpError.js';

const ORDER_NUMBER_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O, 1/I/L

function orderNumber(now = new Date()) {
  const date = now.toISOString().slice(2, 10).replace(/-/g, '');
  const suffix = [...randomBytes(6)].map((b) => ORDER_NUMBER_CHARS[b % ORDER_NUMBER_CHARS.length]).join('');
  return `TIC-${date}-${suffix}`;
}

// What an order charges, in the buyer's currency at the locked rate. Null for
// orders placed before local-currency payments existed (step 5), which have
// no charge; every view must cope with that.
export function chargeView(o) {
  const c = o.charge;
  if (!c?.currency || !Number.isInteger(c.totalMinor)) return null;
  return {
    currency: c.currency,
    fxRate: c.fxRate,
    testRate: c.fxSource === 'test_fallback',
    subtotalMinor: c.subtotalMinor,
    shippingMinor: c.shippingMinor,
    totalMinor: c.totalMinor,
    commissionMinor: c.commissionMinor,
    sellerNetMinor: c.sellerNetMinor,
  };
}

// The buyer's view leaves out TICSTO's commission and the seller's net.
function buyerCharge(o) {
  const c = chargeView(o);
  if (!c) return null;
  const { commissionMinor: _commission, sellerNetMinor: _net, ...buyer } = c;
  return buyer;
}

// What the buyer sees about their orders.
export function buyerOrderView(o) {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    checkoutId: o.checkoutId,
    status: o.status,
    shop: o.shop?.name ? { name: o.shop.name, slug: o.shop.slug } : undefined,
    items: o.items.map((i) => ({ productId: i.product, title: i.title, image: i.image, unitPriceUsdCents: i.unitPriceUsdCents, qty: i.qty })),
    subtotalCents: o.amounts.subtotalCents,
    shippingCents: o.amounts.shippingCents,
    totalCents: o.amounts.totalCents,
    // What the buyer pays, in their currency at the rate locked at checkout
    charge: buyerCharge(o),
    paid: o.payment.status === 'successful',
    shippingAddress: o.shippingAddress,
    reservationExpiresAt: o.reservation.status === 'held' ? o.reservation.expiresAt : undefined,
    shippedAt: o.shippedAt,
    trackingNote: o.tracking?.note,
    deliveredAt: o.deliveredAt,
    escrow: { status: o.escrow.status, autoReleaseAt: o.escrow.autoReleaseAt, releasedAt: o.escrow.releasedAt },
    canConfirmDelivery: o.status === 'shipped' && o.escrow.status === 'held',
    canDispute: ['paid', 'shipped', 'delivered'].includes(o.status) && o.escrow.status === 'held',
    // Refunded in part or in full (decision 9.3/9.4)
    refundedMinor: o.settlement?.refundMinor || 0,
    // After confirming, the buyer can still report a problem until escrow.autoReleaseAt.
    confirmationDisputeHours: business.confirmationDisputeHours,
    createdAt: o.createdAt,
  };
}

function checkoutView(orders) {
  const paid = orders.every((o) => o.payment.status === 'successful');
  return {
    checkoutId: orders[0].checkoutId,
    status: paid ? 'paid' : orders.every((o) => o.status === 'pending_payment') ? 'awaiting_payment' : orders[0].status,
    expiresAt: !paid && orders[0].reservation.status === 'held' ? orders[0].reservation.expiresAt : undefined,
    totalCents: orders.reduce((sum, o) => sum + o.amounts.totalCents, 0),
    charge: orders.every(chargeView) ? { ...checkoutTotals(orders), fxRate: orders[0].charge.fxRate, testRate: orders[0].charge.fxSource === 'test_fallback' } : null,
    orders: orders.map(buyerOrderView),
  };
}

export async function quote(req, res) {
  const country = req.body.country ?? req.user?.country;
  const result = await quoteCart(req.body.items, { buyerId: req.user?.id, country });
  const body = publicQuote(result);
  // An estimate in the buyer's currency at today's rate (locked only at checkout).
  const currency = country ? chargeCurrencyFor(country) : 'USD';
  if (currency !== 'USD' && result.totalCents > 0) {
    const fx = await getRate(currency, req.app.locals.flutterwave).catch(() => null);
    if (fx) body.charge = { currency, fxRate: fx.rate, totalMinor: convertMinor(result.totalCents, fx.rate), estimate: true, ...(fx.source === 'test_fallback' && { testRate: true }) };
  }
  res.json({ quote: body });
}

export async function createCheckout(req, res) {
  const { items, address, saveAddress, expectedTotalCents } = req.body;
  const buyerId = req.user.id;

  // One checkout at a time: starting a new one gives back stock held by the last.
  const previous = await Order.find({ buyer: buyerId, status: 'pending_payment', 'reservation.status': 'held' }, { _id: 1 });
  for (const { _id } of previous) await releaseReservation(_id, 'Replaced by a newer checkout');

  const cart = await quoteCart(items, { buyerId, country: address.country });
  if (!cart.canCheckout) {
    throw Object.assign(new HttpError(409, 'Some items in your cart need attention before you can check out.'), { quote: publicQuote(cart) });
  }
  if (cart.totalCents !== expectedTotalCents) {
    throw Object.assign(new HttpError(409, 'Prices or shipping changed since you opened your cart. Please check the new total.'), { quote: publicQuote(cart) });
  }

  // Lock the exchange rate first: if there's no usable rate, stop before
  // holding any stock.
  const currency = chargeCurrencyFor(address.country);
  const fx = await getRate(currency, req.app.locals.flutterwave);

  const allLines = cart.shops.flatMap((s) => s.lines);
  try {
    await takeStock(allLines);
  } catch (err) {
    if (!(err instanceof StockError)) throw err;
    const fresh = await quoteCart(items, { buyerId, country: address.country });
    throw Object.assign(new HttpError(409, 'Someone just bought the last of an item in your cart. Please check your cart.'), { quote: publicQuote(fresh) });
  }

  const checkoutId = randomUUID();
  const now = new Date();
  const expiresAt = reservationExpiry(now);
  let orders;
  try {
    orders = await Order.insertMany(
      cart.shops.map((s) => {
        const { items: lines, amounts } = orderAmounts(
          s.lines.map((l) => ({ product: l.productId, title: l.title, image: l.image ?? undefined, unitPriceUsdCents: l.unitPriceUsdCents, qty: l.qty, commissionRate: l.commissionRate })),
          s.shippingCents
        );
        return {
          orderNumber: orderNumber(now),
          checkoutId,
          buyer: buyerId,
          shop: s.shopId,
          items: lines,
          amounts,
          charge: chargeAmounts(amounts, currency, fx),
          shippingAddress: address,
          payment: { txRef: `ticsto-${checkoutId}-0`, status: 'pending' },
          status: 'pending_payment',
          reservation: { status: 'held', expiresAt },
          statusHistory: [{ status: 'pending_payment', at: now, by: buyerId }],
        };
      })
    );
  } catch (err) {
    await returnStock(allLines);
    throw err;
  }

  if (saveAddress) {
    req.user.addresses = [{ ...address, label: 'Default' }];
    await req.user.save();
  }

  await Order.populate(orders, { path: 'shop', select: 'name slug' });
  res.status(201).json({ checkout: checkoutView(orders) });
}

async function findCheckout(req) {
  const orders = await Order.find({ checkoutId: String(req.params.checkoutId), buyer: req.user.id }).populate('shop', 'name slug');
  if (!orders.length) throw new HttpError(404, 'Checkout not found.');
  return orders;
}

export async function getCheckout(req, res) {
  res.json({ checkout: checkoutView(await findCheckout(req)) });
}

export async function cancelCheckout(req, res) {
  const orders = await findCheckout(req);
  for (const o of orders) await releaseReservation(o._id, 'Cancelled by the buyer before paying');
  res.json({ checkout: checkoutView(await findCheckout(req)) });
}

export async function myOrders(req, res) {
  const orders = await Order.find({ buyer: req.user.id }).sort({ createdAt: -1 }).limit(100).populate('shop', 'name slug');
  res.json({ orders: orders.map(buyerOrderView) });
}

export function checkoutConfig(_req, res) {
  res.json({ allowCrossBorder: business.allowCrossBorder, reservationMinutes: business.stockReservationMinutes });
}

// Starts a Flutterwave payment; the browser is sent to the returned link.
export async function payCheckout(req, res) {
  const orders = await findCheckout(req);
  const { link } = await startPayment(orders, req.user, req.app.locals.flutterwave);
  res.json({ link });
}

// Called when the buyer comes back from Flutterwave. Checks the transaction
// with Flutterwave itself before marking anything paid.
export async function verifyCheckout(req, res) {
  await findCheckout(req); // must be this buyer's checkout
  const result = await confirmPayment(req.body.transactionId, req.app.locals.flutterwave, { checkoutId: String(req.params.checkoutId) });
  res.json({ result: result.status, checkout: checkoutView(await findCheckout(req)) });
}

// Flutterwave webhook. Authenticated by the verif-hash header, then the
// transaction is fetched from Flutterwave again; the body is never trusted.
export async function flutterwaveWebhook(req, res) {
  if (!webhookHashMatches(req.get('verif-hash'))) return res.status(401).json({ error: { message: 'Invalid signature.' } });
  const event = req.body?.event;
  const id = req.body?.data?.id;
  if (event === 'transfer.completed' && id) return transferWebhook(req, res, id);
  if (event !== 'charge.completed' || !id) return res.status(200).json({ received: true, ignored: true });
  try {
    const result = await confirmPayment(id, req.app.locals.flutterwave);
    res.status(200).json({ received: true, result: result.status });
  } catch (err) {
    // 4xx: not ours or unknown; acknowledge so Flutterwave stops retrying.
    // 5xx: temporary; let Flutterwave retry later.
    if (err.status && err.status < 500) return res.status(200).json({ received: true, ignored: true });
    throw err;
  }
}

// A seller payout changed status. The transfer is fetched from Flutterwave
// again; only TICSTO's own payout references are acted on.
async function transferWebhook(req, res, id) {
  const flutterwave = req.app.locals.flutterwave;
  let transfer;
  try {
    transfer = await flutterwave.getTransfer(id);
  } catch (err) {
    // Flutterwave doesn't know this transfer: acknowledge. No answer: let it retry.
    if (err.refused) return res.status(200).json({ received: true, ignored: true });
    throw err;
  }
  if (!String(transfer.reference ?? '').startsWith('ticsto-po-')) return res.status(200).json({ received: true, ignored: true });
  const payout = await applyTransferStatus(transfer, { flutterwave });
  res.status(200).json({ received: true, ...(payout ? { status: payout.status } : { ignored: true }) });
}
