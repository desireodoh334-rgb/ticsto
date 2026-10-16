import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import Container from '../../components/layout/Container.jsx';
import { api } from '../../api/client.js';
import { formatUsd } from '../../utils/money.js';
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

export default function CheckoutStatusPage() {
  const { checkoutId } = useParams();
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(false);
  const checkout = state.checkout;
  const countdown = useCountdown(checkout?.status === 'awaiting_payment' ? checkout.expiresAt : null);

  useEffect(() => {
    api(`/checkout/${encodeURIComponent(checkoutId)}`)
      .then((d) => setState({ checkout: d.checkout }))
      .catch((err) => setState({ error: err.message }));
  }, [checkoutId]);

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
        {state.loading && <p role="status">Loading…</p>}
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
              {checkout.status === 'awaiting_payment' && !expired && (
                <>
                  <p role="timer" aria-live="off">
                    Your items are held for <strong>{countdown?.text}</strong>.
                  </p>
                  <button type="button" className={`btn btn-primary ${styles.full}`} disabled>
                    Pay now
                  </button>
                  <Alert variant="warning" title="Payment isn’t switched on yet.">
                    <p>Paying with Flutterwave (test mode) comes in the next step.</p>
                  </Alert>
                  <button type="button" className={`btn btn-secondary ${styles.full}`} disabled={busy} onClick={cancel}>
                    Cancel order
                  </button>
                </>
              )}
              {(expired || checkout.status === 'cancelled') && (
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
