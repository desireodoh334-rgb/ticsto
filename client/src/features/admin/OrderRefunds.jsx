import { useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate, formatMoney, majorToMinor } from '../../utils/money.js';
import styles from './Admin.module.css';
import { newRequestId } from '../../utils/requestId.js';

const FLAG_LABELS = { refund_needed: 'Sold out before payment', payment_mismatch: 'Payment didn’t match the order', duplicate_payment: 'Paid twice' };

// Records a refund (decisions 9.3, 9.4). `flag` = refund for that flag;
// otherwise a refund on a completed order, with a warning step if the seller
// was already paid and would end up owing TICSTO.
function RefundForm({ order, flag, onDone }) {
  const fixedFull = flag?.type === 'refund_needed';
  const [amount, setAmount] = useState(flag?.amountMinor ? String(flag.amountMinor / 100) : '');
  const [reason, setReason] = useState('');
  const [warning, setWarning] = useState('');
  const [state, setState] = useState({});
  const [requestId] = useState(newRequestId);
  async function submit(e, confirmNegative = false) {
    e?.preventDefault();
    const amountMinor = fixedFull ? undefined : majorToMinor(amount);
    if (!fixedFull && amountMinor == null) return setState({ fields: { amountMinor: 'Enter an amount in naira, e.g. 5000 or 5,000.50.' } });
    setState({ busy: true });
    try {
      await api(`/admin/orders/${order.id}/refund`, { method: 'POST', body: { reason, requestId, ...(flag && { flagId: flag.id }), ...(amountMinor != null && { amountMinor }), ...(confirmNegative && { confirmNegative: true }) } });
      setWarning('');
      setState({});
      onDone();
    } catch (err) {
      if (err.fields?.confirmNegative) {
        setWarning(errorText(err));
        setState({});
      } else setState({ error: errorText(err), fields: err.fields });
    }
  }
  return (
    <form onSubmit={submit} noValidate className={styles.reject}>
      {state.error && !state.fields && <Alert variant="error" title={state.error} />}
      {fixedFull ? (
        <p>Full refund: {formatMoney(order.charge.totalMinor, order.charge.currency)}.</p>
      ) : (
        <Field label={`Refund amount (${flag?.currency ?? order.charge?.currency ?? 'NGN'})`} inputMode="decimal" value={amount} error={state.fields?.amountMinor} onChange={(e) => setAmount(e.target.value)} />
      )}
      <Field label="Reason (required)" as="textarea" rows={2} value={reason} error={state.fields?.reason} onChange={(e) => setReason(e.target.value)} />
      {warning ? (
        <Alert variant="warning" title="The seller has already been paid.">
          <p>{warning}</p>
          <div className={styles.filterButtons}>
            <button type="button" className="btn btn-primary" disabled={state.busy} onClick={(e) => submit(e, true)}>
              Record the refund anyway
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setWarning('')}>
              Cancel
            </button>
          </div>
        </Alert>
      ) : (
        <button type="submit" className="btn btn-secondary" disabled={state.busy}>
          {state.busy ? 'Saving…' : 'Record refund'}
        </button>
      )}
    </form>
  );
}

export default function OrderRefunds({ order, refunds, disputes, onChanged }) {
  const flags = (order.flags ?? []).filter((f) => f.id && FLAG_LABELS[f.type]);
  const completed = order.escrow?.status === 'released' && order.charge;
  const list = Array.isArray(refunds) ? refunds : [];
  return (
    <div>
      <h3>Refunds</h3>
      {(disputes ?? []).map((d) => (
        <p key={d.id}>
          <Link to={`/disputes/${d.id}`}>{d.isOpen ? 'Open dispute: decide it there' : 'Dispute (decided)'}</Link>
        </p>
      ))}
      {list.length === 0 ? (
        <p className={styles.muted}>No refunds recorded.</p>
      ) : (
        <ul>
          {list.map((r) => (
            <li key={r.id}>
              {formatMoney(r.amountMinor, r.currency)} · {r.status === 'sent' ? `sent ${formatDate(r.sentAt)} (Flutterwave ${r.flutterwaveRef})` : 'owed: send it in the Flutterwave dashboard, then mark it sent under Disputes'} · {r.reason}
            </li>
          ))}
        </ul>
      )}
      {flags.map((f) => (
        <div key={f.id} className={styles.card}>
          <p>
            <strong>{FLAG_LABELS[f.type]}</strong>: {f.reason}
          </p>
          <RefundForm order={order} flag={f} onDone={onChanged} />
        </div>
      ))}
      {completed && (
        <div className={styles.card}>
          <p>
            <strong>Refund on this completed order</strong> (e.g. a chargeback). It reduces what the seller is owed and TICSTO’s commission.
          </p>
          <RefundForm order={order} onDone={onChanged} />
        </div>
      )}
    </div>
  );
}
