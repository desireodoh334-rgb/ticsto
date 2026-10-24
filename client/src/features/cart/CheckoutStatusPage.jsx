import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import Container from '../../components/layout/Container.jsx';
import OrderActions from '../buyer/OrderActions.jsx';
import { api, errorText } from '../../api/client.js';
import { formatMoney, formatRate, formatUsd } from '../../utils/money.js';
import styles from './Cart.module.css';
import { afterVerifyError, RETRY_DELAYS_MS } from './verifyRetry.js';

function useCountdown(until) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!until) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  if (!until) return null;
  const ms = Math.max(0, new Date(until).getTime() - now);
  return { ms, text: `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}` };
}

// What the buyer sees after coming back from Flutterwave. The order is only
// "paid" once the server has checked the payment with Flutterwave itself.
const RESULTS = {
  paid: { variant: 'success', title: 'Payment received. Thank you!', text: 'Your order is now with the seller, who will ship it. TICSTO holds your payment until it’s delivered.' },
  failed: { variant: 'error', title: 'The payment didn’t go through.', text: 'No money was taken. You can try again while your items are held.' },
  pending: { variant: 'warning', title: 'Your payment is still being processed.', text: 'This can take a few minutes for bank transfer and USSD. Check again in a moment.' },
  mismatch: { variant: 'warning', title: 'We couldn’t match your payment to this order.', text: 'Your order isn’t marked as paid yet. Our team has been alerted and will contact you.' },
  cancelled: { variant: 'warning', title: 'You didn’t finish paying.', text: 'No money was taken. You can try again while your items are held.' },
  checking: {
    variant: 'warning',
    title: 'We’re still checking your payment.',
    text: 'We couldn’t get an answer from the payment provider yet. Don’t pay again: if money left your account, this order will update. Check again in a minute.',
  },
};


export default function CheckoutStatusPage() {
  const { checkoutId } = useParams();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [verifying, setVerifying] = useState(false);
  // The transaction to re-check after a "pending" or "checking" answer.
  const [pendingTx, setPendingTx] = useState(null);
  const checkout = state.checkout;
  const countdown = useCountdown(checkout?.status === 'awaiting_payment' ? checkout.expiresAt : null);
  const returned = useRef({ status: params.get('status'), transactionId: params.get('transaction_id') });
  const started = useRef(null);
  const path = `/checkout/${encodeURIComponent(checkoutId)}`;

  // Asks the server to verify with Flutterwave. Temporary failures keep the
  // page in "checking" and retry; they never contradict an order that is paid.
  async function verify(transactionId, attempt = 0) {
    setVerifying(true);
    try {
      const d = await api(`${path}/verify`, { method: 'POST', body: { transactionId } });
      setResult(d.result);
      setPendingTx(d.result === 'pending' ? transactionId : null);
      setState({ checkout: d.checkout });
      setVerifying(false);
    } catch (err) {
      // The webhook may already have marked it paid.
      const d = err.status >= 400 && err.status < 500 ? null : await api(path).catch(() => null);
      if (d) setState({ checkout: d.checkout });
      const next = afterVerifyError(err, d?.checkout ?? state.checkout, attempt);
      if (next === 'retry') {
        setTimeout(() => verify(transactionId, attempt + 1), RETRY_DELAYS_MS[attempt]);
        return;
      }
      if (next === 'error') setState((s) => ({ ...s, loading: false, error: errorText(err) }));
      setResult(next === 'error' ? null : next);
      setPendingTx(next === 'checking' ? transactionId : null);
      setVerifying(false);
    }
  }

  useEffect(() => {
    // Once per checkout, even when React runs effects twice in development.
    if (started.current === checkoutId) return;
    started.current = checkoutId;
    const { status, transactionId } = returned.current;
    if (status || transactionId) setParams({}, { replace: true });
    if (transactionId && /^\d{1,20}$/.test(transactionId)) {
      // Back from Flutterwave: ask the server to verify. The status in the URL is never trusted.
      verify(transactionId);
      return;
    }
    if (status === 'cancelled') setResult('cancelled');
    api(path)
      .then((d) => setState({ checkout: d.checkout }))
      .catch((err) => setState({ error: errorText(err) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutId]);

  const replaceOrder = (order) => setState((s) => ({ ...s, checkout: { ...s.checkout, orders: s.checkout.orders.map((o) => (o.id === order.id ? order : o)) } }));

  async function pay() {
    setBusy(true);
    try {
      const { link } = await api(`/checkout/${encodeURIComponent(checkoutId)}/pay`, { method: 'POST' });
      window.location.assign(link);
    } catch (err) {
      setState((s) => ({ ...s, error: errorText(err) }));
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      const d = await api(`/checkout/${encodeURIComponent(checkoutId)}/cancel`, { method: 'POST' });
      setState({ checkout: d.checkout });
    } catch (err) {
      setState((s) => ({ ...s, error: errorText(err) }));
    } finally {
      setBusy(false);
    }
  }

  const expired = countdown && countdown.ms === 0;

  return (
    <Container>
      <title>Your order · TICSTO</title>
      <div className={styles.page}>
        <h1>Your order</h1>
        {verifying ? <p role="status">Checking your payment…</p> : state.loading && <p role="status">Loading…</p>}
        {!verifying && result && RESULTS[result] && (
          <Alert variant={RESULTS[result].variant} title={RESULTS[result].title}>
            <p>{RESULTS[result].text}</p>
            {pendingTx && (
              <button type="button" className="btn btn-secondary" disabled={verifying} onClick={() => verify(pendingTx, RETRY_DELAYS_MS.length)}>
                Check again
              </button>
            )}
          </Alert>
        )}
        {/* A paid order never shows an error from a later check. */}
        {state.error && checkout?.status !== 'paid' && <Alert variant="error" title={state.error} />}
        {checkout && (
          <div className={styles.layout}>
            <div>
              {checkout.orders.map((o) => (
                <section key={o.id} className={styles.group} aria-label={`Order ${o.orderNumber}`}>
                  <h2 className={styles.shopName}>
                    {o.orderNumber} <StatusBadge status={o.status} />
                  </h2>
                  <p className={styles.muted}>From {o.shop?.name}</p>
                  <ul className={styles.lines}>
                    {o.items.map((i) => (
                      <li key={i.productId} className={styles.simpleLine}>
                        <span>
                          {i.title} × {i.qty}
                        </span>
                        <span>{formatUsd(i.unitPriceUsdCents * i.qty)}</span>
                      </li>
                    ))}
                    <li className={styles.simpleLine}>
                      <span>Shipping</span>
                      <span>{o.shippingCents === 0 ? 'Free' : formatUsd(o.shippingCents)}</span>
                    </li>
                  </ul>
                  <OrderActions order={o} onChange={replaceOrder} />
                </section>
              ))}
            </div>
            <aside className={styles.summary} aria-label="Payment">
              <p className={styles.grandRow}>
                <span>Total</span>
                <span>{formatUsd(checkout.totalCents)}</span>
              </p>
              {checkout.charge && checkout.charge.currency !== 'USD' && (
                <>
                  <p className={styles.grandRow}>
                    <span>You pay</span>
                    <span>{formatMoney(checkout.charge.totalMinor, checkout.charge.currency)}</span>
                  </p>
                  <p className={`${styles.muted} ${styles.subtle}`}>Rate fixed when you ordered: {formatRate(checkout.charge.fxRate, checkout.charge.currency)}.</p>
                  {checkout.charge.testRate && (
                    <Alert variant="warning" title="TEST RATE">
                      <p>This order uses a fixed test-mode exchange rate because Flutterwave’s rate wasn’t available. This only happens in test mode.</p>
                    </Alert>
                  )}
                </>
              )}
              {checkout.status === 'awaiting_payment' && !expired && (
                <>
                  <p role="timer" aria-live="off">
                    Your items are held for <strong>{countdown?.text}</strong>.
                  </p>
                  <button type="button" className={`btn btn-primary ${styles.full}`} disabled={busy} onClick={pay}>
                    {busy ? 'Opening Flutterwave…' : 'Pay now'}
                  </button>
                  <p className={`${styles.muted} ${styles.subtle}`}>Card, bank transfer or USSD, on Flutterwave’s payment page (test mode).</p>
                  <button type="button" className={`btn btn-secondary ${styles.full}`} disabled={busy} onClick={cancel}>
                    Cancel order
                  </button>
                </>
              )}
              {(expired || checkout.status === 'cancelled') && checkout.status !== 'paid' && (
                <Alert variant="warning" title={expired && checkout.status !== 'cancelled' ? 'Time’s up: this order wasn’t paid in time.' : 'This order was cancelled.'}>
                  <p>
                    The items were released. <Link to="/products">Continue shopping</Link>
                  </p>
                </Alert>
              )}
            </aside>
          </div>
        )}
      </div>
    </Container>
  );
}
