import { useState } from 'react';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import { Link } from 'react-router';
import { formatDate, formatDateTime, formatMoney } from '../../utils/money.js';
import styles from './Account.module.css';
import { pluralOr } from '../../utils/plural.js';
import OrderReviews from '../reviews/OrderReviews.jsx';

const REASONS = [
  { value: 'not_received', label: 'It hasn’t arrived' },
  { value: 'not_as_described', label: 'It isn’t what was described' },
  { value: 'damaged', label: 'It arrived damaged' },
  { value: 'other', label: 'Something else' },
];

function statusText(o) {
  switch (o.status) {
    case 'paid':
      return 'Paid. The seller is getting your order ready. TICSTO holds your payment until it’s delivered.';
    case 'shipped':
      return `Shipped on ${formatDate(o.shippedAt)}. Your payment goes to the seller on ${formatDate(o.escrow.autoReleaseAt)}, or when you confirm delivery. If something is wrong, report it before then.`;
    case 'delivered':
      return `You confirmed delivery on ${formatDateTime(o.deliveredAt)}. If something is wrong, you can still report a problem until ${formatDateTime(o.escrow.autoReleaseAt)}. After that, your payment goes to the seller.`;
    case 'completed':
      return o.deliveredAt ? `You confirmed delivery on ${formatDate(o.deliveredAt)}. Payment was released to the seller.` : `Completed. Payment was released to the seller on ${formatDate(o.escrow.releasedAt)}.`;
    case 'disputed':
      return 'You reported a problem. Payment to the seller is on hold while TICSTO looks into it.';
    case 'refunded':
      return 'This order was refunded in full. The refund goes back to the way you paid; banks can take a few days to show it.';
    case 'partially_refunded':
      return `Part of this order was refunded${o.refundedMinor && o.charge ? ` (${formatMoney(o.refundedMinor, o.charge.currency)})` : ''}. The refund goes back to the way you paid.`;
    default:
      return null;
  }
}

// After payment: what's happening with one order, confirm delivery, report a problem.
export default function OrderActions({ order, onChange }) {
  const [mode, setMode] = useState(null); // 'confirm' | 'dispute'
  const [form, setForm] = useState({ reason: '', description: '' });
  const [state, setState] = useState({});
  const text = statusText(order);

  async function send(path, body) {
    setState({ busy: true });
    try {
      const d = await api(`/orders/${order.id}/${path}`, { method: 'POST', body });
      setMode(null);
      setState({});
      onChange(d.order);
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }

  if (!text) return null;
  return (
    <div className={styles.orderActions}>
      <p className={styles.muted}>{text}</p>
      {order.status === 'completed' && <OrderReviews orderId={order.id} />}
      {order.status === 'disputed' && (
        <p>
          <Link to={`/orders/${order.id}/dispute`}>See the problem report: messages and photos</Link>
        </p>
      )}
      {order.trackingNote && <p className={styles.muted}>Seller’s tracking note: {order.trackingNote}</p>}
      {state.error && !state.fields && <Alert variant="error" title={state.error} />}

      {mode === 'confirm' && (
        <div className={styles.confirmBox}>
          <p>
            <strong>Did everything arrive as described?</strong> After you confirm, you have {pluralOr(order.confirmationDisputeHours, 'hour', 'a short time')} to report a problem. Then your payment goes to the
            seller.
          </p>
          <div className={styles.buttonRow}>
            <button type="button" className="btn btn-primary" disabled={state.busy} onClick={() => send('confirm-delivery')}>
              Yes, I received it
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setMode(null)}>
              Not yet
            </button>
          </div>
        </div>
      )}

      {mode === 'dispute' && (
        <form
          className={styles.confirmBox}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            send('dispute', form);
          }}
        >
          <Field label="What went wrong?" as="select" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} error={state.fields?.reason}>
            <option value="">Choose one</option>
            {REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Field>
          <Field
            label="Tell us more"
            as="textarea"
            rows={3}
            maxLength={2000}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            error={state.fields?.description}
          />
          <p className={styles.muted}>Payment to the seller is put on hold while TICSTO looks into it.</p>
          <div className={styles.buttonRow}>
            <button type="submit" className="btn btn-primary" disabled={state.busy}>
              Report the problem
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setMode(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {!mode && (order.canConfirmDelivery || order.canDispute) && (
        <div className={styles.buttonRow}>
          {order.canConfirmDelivery && (
            <button type="button" className="btn btn-primary" onClick={() => setMode('confirm')}>
              I’ve received it
            </button>
          )}
          {order.canDispute && (
            <button type="button" className="btn btn-secondary" onClick={() => setMode('dispute')}>
              Report a problem
            </button>
          )}
        </div>
      )}
    </div>
  );
}
