import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import Container from '../../components/layout/Container.jsx';
import { api } from '../../api/client.js';
import { formatMoney, formatRate, formatUsd } from '../../utils/money.js';
import styles from './Cart.module.css';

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
  paid: { variant: 'success', title: 'Payment received. Thank you!', text: 'The sellers have been told to get your order ready.' },
  failed: { variant: 'error', title: 'The payment didn’t go through.', text: 'No money was taken. You can try again while your items are held.' },
  pending: { variant: 'warning', title: 'Your payment is still being processed.', text: 'This can take a few minutes for bank transfer and USSD. Check again in a moment.' },
  mismatch: { variant: 'warning', title: 'We couldn’t match your payment to this order.', text: 'Your order isn’t marked as paid yet. Our team has been alerted and will contact you.' },
  cancelled: { variant: 'warning', title: 'You didn’t finish paying.', text: 'No money was taken. You can try again while your items are held.' },
};

export default function CheckoutStatusPage() {
  const { checkoutId } = useParams();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  // Kept after a "pending" answer so the buyer can ask the server to check again.
  const [pendingTx, setPendingTx] = useState(null);
  const checkout = state.checkout;
  const countdown = useCountdown(checkout?.status === 'awaiting_payment' ? checkout.expiresAt : null);
  const returned = useRef({ status: params.get('status'), transactionId: params.get('transaction_id') });

  useEffect(() => {
    const path = `/checkout/${encodeURIComponent(checkoutId)}`;
    const { status, transactionId } = returned.current;
    let request;
    if (transactionId && /^\d{1,20}$/.test(transactionId)) {
      // Back from Flutterwave: ask the server to verify. The status in the URL is never trusted.
      request = api(`${path}/verify`, { method: 'POST', body: { transactionId } }).then((d) => {
        setResult(d.result);
        setPendingTx(d.result === 'pending' ? transactionId : null);
        return d;
      });
    } else {
      if (status === 'cancelled') setResult('cancelled');
      request = api(path);
    }
    if (status || transactionId) setParams({}, { replace: true });
    request.then((d) => setState({ checkout: d.checkout })).catch((err) => setState({ error: err.message }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutId]);

  async function checkAgain() {
    setBusy(true);
    try {
      const d = await api(`/checkout/${encodeURIComponent(checkoutId)}/verify`, { method: 'POST', body: { transactionId: pendingTx } });
      setResult(d.result);
      if (d.result !== 'pending') setPendingTx(null);
      setState({ checkout: d.checkout });
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }));
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    setBusy(true);
    try {
      const { link } = await api(`/checkout/${encodeURIComponent(checkoutId)}/pay`, { method: 'POST' });
      window.location.assign(link);
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }));
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      const d = await api(`/checkout/${encodeURIComponent(checkoutId)}/cancel`, { method: 'POST' });
      setState({ checkout: d.checkout });
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }));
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
        {state.loading && <p role="status">{returned.current.transactionId ? 'Checking your payment…' : 'Loading…'}</p>}
        {result && RESULTS[result] && (
          <Alert variant={RESULTS[result].variant} title={RESULTS[result].title}>
            <p>{RESULTS[result].text}</p>
            {pendingTx && (
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={checkAgain}>
                Check again
              </button>
            )}
          </Alert>
        )}
        {state.error && <Alert variant="error" title={state.error} />}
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
                </section>
              ))}
            </div>
            <aside className={styles.summary} aria-label="Payment">
              <p className={styles.grandRow}>
                <span>Total</span>
                <span>{formatUsd(checkout.totalCents)}</span>
              </p>
              {checkout.charge.currency !== 'USD' && (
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
