import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate, formatDateTime, formatMoney } from '../../utils/money.js';
import styles from './Seller.module.css';
import { pluralOr } from '../../utils/plural.js';

const TABS = [
  { status: 'paid', label: 'To ship' },
  { status: 'shipped', label: 'Shipped' },
  { status: 'delivered', label: 'Delivered' },
  { status: 'completed', label: 'Completed' },
  { status: 'disputed', label: 'Problems' },
  { status: '', label: 'All' },
];

function escrowText(o) {
  if (o.refundHold) return null;
  if (o.status === 'paid') return 'The buyer has paid. TICSTO holds the money until you ship and the order is delivered.';
  if (o.status === 'shipped')
    return `Payment is released to you on ${formatDate(o.escrow.autoReleaseAt)}. If the buyer confirms delivery sooner, it's released ${pluralOr(o.confirmationDisputeHours, 'hour', 'a short time')} after they confirm.`;
  if (o.status === 'delivered')
    return `The buyer confirmed delivery on ${formatDateTime(o.deliveredAt)}. Payment is released to you on ${formatDateTime(o.escrow.autoReleaseAt)}, unless they report a problem before then.`;
  if (o.status === 'completed') return `Payment released on ${formatDate(o.escrow.releasedAt)}. It will be sent to your payout account.`;
  if (o.status === 'disputed') return 'The buyer reported a problem. Payment is on hold until TICSTO resolves it.';
  return null;
}

function ShipForm({ order, onShipped }) {
  const [note, setNote] = useState('');
  const [state, setState] = useState({});
  async function submit(e) {
    e.preventDefault();
    setState({ busy: true });
    try {
      const d = await api(`/seller/orders/${order.id}/ship`, { method: 'POST', body: { note } });
      onShipped(d.order);
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }
  return (
    <form onSubmit={submit} className={styles.shipForm} noValidate>
      <Field
        label="Tracking note (optional)"
        hint="Courier and tracking number, or how it was sent. The buyer sees this."
        as="textarea"
        rows={2}
        maxLength={300}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        error={state.fields?.note}
      />
      {state.error && !state.fields?.note && <Alert variant="error" title={state.error} />}
      <button type="submit" className="btn btn-primary" disabled={state.busy}>
        {state.busy ? 'Saving…' : 'Mark as shipped'}
      </button>
    </form>
  );
}

function OrderCard({ order, onChange }) {
  const c = order.charge;
  const a = order.shippingAddress;
  const text = escrowText(order);
  return (
    <li className={styles.orderCard}>
      <div className={styles.titleRow}>
        <h2 className={styles.sectionTitle}>
          {order.orderNumber} <StatusBadge status={order.status} />
        </h2>
        <span className={styles.note}>Paid {formatDate(order.paidAt)}</span>
      </div>
      {order.newSellerHoldDays > 0 && ['shipped', 'delivered'].includes(order.status) && (
        <p className={styles.note}>
          Your first orders are held a little longer. This helps protect buyers.
          {order.status === 'shipped' && order.escrow.autoReleaseAt && ` Release date: ${formatDate(order.escrow.autoReleaseAt)}.`}
        </p>
      )}
      {order.refundHold && (
        <Alert variant="warning" title="Don’t ship this order.">
          <p>The item sold out before the payment arrived, so TICSTO is refunding the buyer.</p>
        </Alert>
      )}
      <div className={styles.orderGrid}>
        <div>
          <h3 className={styles.smallHeading}>Items</h3>
          <ul className={styles.plainList}>
            {order.items.map((i) => (
              <li key={i.productId}>
                {i.title} × {i.qty}
              </li>
            ))}
          </ul>
          <h3 className={styles.smallHeading}>Deliver to</h3>
          <address className={styles.address}>
            {a.fullName}
            <br />
            {a.line1}
            {a.line2 && (
              <>
                <br />
                {a.line2}
              </>
            )}
            <br />
            {a.city}, {a.region}
            <br />
            {a.phone}
          </address>
        </div>
        {c ? (
          <dl className={styles.details}>
            <dt>Buyer paid</dt>
            <dd>{formatMoney(c.totalMinor, c.currency)}</dd>
            <dt>TICSTO commission</dt>
            <dd>−{formatMoney(c.commissionMinor, c.currency)}</dd>
            {order.settlement && (
              <>
                <dt>Refunded to the buyer</dt>
                <dd>−{formatMoney(order.settlement.refundMinor, c.currency)}</dd>
              </>
            )}
            <dt>You receive</dt>
            <dd>
              <strong>{formatMoney(order.settlement ? order.settlement.sellerNetMinor : c.sellerNetMinor, c.currency)}</strong>
              {order.settlement && <span className={styles.note}> (commission {formatMoney(order.settlement.commissionMinor, c.currency)})</span>}
            </dd>
          </dl>
        ) : (
          <p className={styles.note}>Amounts aren’t available for this order.</p>
        )}
      </div>
      {c?.testRate && <p className={styles.note}>TEST RATE: this order used the test-mode exchange rate.</p>}
      {text && <p className={styles.note}>{text}</p>}
      {order.trackingNote && (
        <p className={styles.note}>
          Tracking note: <span className={styles.preLine}>{order.trackingNote}</span>
        </p>
      )}
      {order.status === 'disputed' && (
        <p>
          <Link to={`/orders/${order.id}/dispute`}>Respond to the buyer’s problem report (you have 3 days)</Link>
        </p>
      )}
      {order.status === 'paid' && !order.refundHold && <ShipForm order={order} onShipped={onChange} />}
    </li>
  );
}

export default function SellerOrdersPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'paid';
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    setState({ loading: true });
    api(`/seller/orders${status ? `?status=${status}` : ''}`)
      .then((d) => setState({ orders: d.orders }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [status]);

  const replace = (order) => setState((s) => ({ orders: s.orders.map((o) => (o.id === order.id ? order : o)) }));

  return (
    <>
      <title>Orders · TICSTO</title>
      <h1>Orders</h1>
      <div className={styles.tabs} role="group" aria-label="Filter by status">
        {TABS.map((t) => (
          <button key={t.label} type="button" className={styles.tab} aria-pressed={status === t.status} onClick={() => setParams({ status: t.status })}>
            {t.label}
          </button>
        ))}
      </div>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.orders?.length === 0 && <p className={styles.note}>No orders here yet.</p>}
      {state.orders?.length > 0 && (
        <ul className={styles.orderList}>
          {state.orders.map((o) => (
            <OrderCard key={o.id} order={o} onChange={replace} />
          ))}
        </ul>
      )}
    </>
  );
}
