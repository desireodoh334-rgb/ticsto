import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate, formatDateTime, formatMoney } from '../../utils/money.js';
import { plural } from '../../utils/plural.js';
import styles from './Admin.module.css';
import { newRequestId } from '../../utils/requestId.js';

const REASONS = { not_received: 'Not received', not_as_described: 'Not as described', damaged: 'Damaged', other: 'Other' };
const OUTCOMES = { release_to_seller: 'Released to seller', refund_full: 'Full refund', refund_partial: 'Partial refund' };
const KINDS = { dispute: 'Dispute', sold_out: 'Sold out before payment', unmatched: 'Payment not matching the order', after_completion: 'After completion' };

// Marks one refund as sent, with Flutterwave's reference and a reason.
function SentForm({ refund, onDone }) {
  const [ref, setRef] = useState('');
  const [reason, setReason] = useState('');
  const [state, setState] = useState({});
  const [requestId] = useState(newRequestId);
  async function submit(e) {
    e.preventDefault();
    setState({ busy: true });
    try {
      await api(`/admin/refunds/${refund.id}/sent`, { method: 'POST', body: { flutterwaveRef: ref, reason, requestId } });
      onDone();
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }
  return (
    <form onSubmit={submit} noValidate className={styles.reject}>
      {state.error && !state.fields && <Alert variant="error" title={state.error} />}
      <Field label="Flutterwave refund reference" value={ref} error={state.fields?.flutterwaveRef} onChange={(e) => setRef(e.target.value)} />
      <Field label="Reason (required)" as="textarea" rows={2} value={reason} error={state.fields?.reason} onChange={(e) => setReason(e.target.value)} />
      <button type="submit" className="btn btn-secondary" disabled={state.busy}>
        Mark as sent
      </button>
    </form>
  );
}

export default function AdminDisputesPage() {
  const [tab, setTab] = useState('open');
  const [state, setState] = useState({ loading: true });
  const [refunds, setRefunds] = useState({ loading: true });

  useEffect(() => {
    setState({ loading: true });
    api(`/admin/disputes${tab === 'decided' ? '?open=0' : ''}`)
      .then((d) => setState({ disputes: d.disputes }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [tab]);
  const loadRefunds = () =>
    api('/admin/refunds?status=owed')
      .then((d) => setRefunds({ list: d.refunds }))
      .catch((err) => setRefunds({ error: errorText(err) }));
  useEffect(() => {
    loadRefunds();
  }, []);

  const disputes = state.disputes ?? [];
  const owed = refunds.list ?? [];
  return (
    <>
      <title>Disputes · TICSTO</title>
      <h1>Disputes</h1>

      <section aria-labelledby="refunds">
        <h2 id="refunds">Refunds to send</h2>
        <p className={styles.muted}>Send each refund in the Flutterwave dashboard (Transactions › the buyer’s payment › Refund), then mark it as sent here with Flutterwave’s reference.</p>
        {refunds.error && <Alert variant="error" title={refunds.error} />}
        {refunds.list && owed.length === 0 && <p className={styles.empty}>None.</p>}
        <ul className={styles.plainList}>
          {owed.map((r) => (
            <li key={r.id} className={styles.card}>
              <p>
                <strong>{formatMoney(r.amountMinor, r.currency)}</strong> to {r.buyer?.name ?? 'the buyer'} ({r.buyer?.email}) · order {r.order?.orderNumber}
                {r.order?.flwTransactionId && ` · Flutterwave payment ${r.order.flwTransactionId}`}
              </p>
              <p className={styles.muted}>
                {KINDS[r.kind] ?? r.kind} · decided {formatDate(r.createdAt)} · {r.reason}
              </p>
              <SentForm refund={r} onDone={loadRefunds} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="disputes">
        <h2 id="disputes">Disputes</h2>
        <div className={styles.tabs} role="group" aria-label="Filter disputes">
          {[
            ['open', 'Open'],
            ['decided', 'Decided'],
          ].map(([value, label]) => (
            <button key={value} type="button" className={styles.tab} aria-pressed={tab === value} onClick={() => setTab(value)}>
              {label}
            </button>
          ))}
        </div>
        {state.loading && <p role="status">Loading…</p>}
        {state.error && <Alert variant="error" title={state.error} />}
        {state.disputes && disputes.length === 0 && <p className={styles.empty}>None.</p>}
        {disputes.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Shop</th>
                  <th scope="col">Problem</th>
                  <th scope="col">Opened</th>
                  <th scope="col">{tab === 'open' ? 'Seller' : 'Decision'}</th>
                </tr>
              </thead>
              <tbody>
                {disputes.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <Link to={`/disputes/${d.id}`}>{d.order?.orderNumber ?? 'Order'}</Link>
                      <br />
                      <span className={styles.muted}>{d.order?.currency ? formatMoney(d.order.totalMinor, d.order.currency) : '—'}</span>
                    </td>
                    <td>{d.shop?.name ?? '—'}</td>
                    <td>
                      {REASONS[d.reason] ?? d.reason}
                      <br />
                      <span className={styles.muted}>{plural(d.evidenceCount ?? 0, 'file')}</span>
                    </td>
                    <td>{formatDate(d.createdAt)}</td>
                    <td>
                      {tab === 'open'
                        ? d.sellerRespondedAt
                          ? `Responded ${formatDate(d.sellerRespondedAt)}`
                          : `No reply yet (due ${formatDateTime(d.sellerRespondBy)})`
                        : (OUTCOMES[d.outcome] ?? '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
