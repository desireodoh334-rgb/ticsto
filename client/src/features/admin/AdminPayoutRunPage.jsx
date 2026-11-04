import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDateTime, formatMoney } from '../../utils/money.js';
import { plural } from '../../utils/plural.js';
import { PAYOUT_LABELS, PayoutActions, RUN_LABELS, SwitchNotice } from './AdminPayoutsPage.jsx';
import styles from './Admin.module.css';

export default function AdminPayoutRunPage() {
  const { id } = useParams();
  const [state, setState] = useState({ loading: true });
  const [reason, setReason] = useState('');
  const [action, setAction] = useState({});

  const load = useCallback(() => {
    api(`/admin/payouts/runs/${id}`)
      .then((d) => setState(d))
      .catch((err) => setState({ error: errorText(err) }));
  }, [id]);
  useEffect(load, [load]);

  async function decide(kind) {
    setAction({ busy: kind });
    try {
      await api(`/admin/payouts/runs/${id}/${kind}`, { method: 'POST', body: kind === 'reject' ? { reason } : {} });
      setAction({ done: kind === 'approve' ? 'Run approved. Transfers were sent to Flutterwave (test mode); their status updates every few minutes.' : 'Run rejected. The money stays owed and goes into the next run.' });
      load();
    } catch (err) {
      setAction({ error: errorText(err), fields: err.fields });
    }
  }

  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;
  const { run } = state;
  const payouts = state.payouts ?? [];
  const held = run.held ?? [];

  return (
    <>
      <title>{`Payout run ${run.day} · TICSTO`}</title>
      <p>
        <Link to="/admin/payouts">← Back to payouts</Link>
      </p>
      <h1>Payout run {run.day}</h1>
      <p>
        <strong>{RUN_LABELS[run.status] ?? run.status}</strong> · {plural(run.payoutCount ?? 0, 'payout')}
        {run.payoutCount ? `, ${formatMoney(run.totalMinor, run.currency)} in total` : ''}
        {run.rejectReason && ` · Rejected: ${run.rejectReason}`}
      </p>
      {action.done && <Alert variant="success" title={action.done} />}

      {run.status === 'awaiting_approval' && (
        <section className={styles.review} aria-labelledby="decision">
          <h2 id="decision">Decision</h2>
          <SwitchNotice enabled={state.enabled} />
          {action.error && !action.fields && <Alert variant="error" title={action.error} />}
          <p>Check the sellers and amounts below. Approving sends one transfer per seller.</p>
          <button type="button" className="btn btn-primary" disabled={!!action.busy || !run.payoutCount} onClick={() => decide('approve')}>
            {action.busy === 'approve' ? 'Sending…' : `Approve and send ${plural(run.payoutCount ?? 0, 'payout')}`}
          </button>
          <div className={styles.reject}>
            <Field label="Reason for rejecting" as="textarea" rows={2} value={reason} error={action.fields?.reason} onChange={(e) => setReason(e.target.value)} />
            <button type="button" className="btn btn-secondary" disabled={!!action.busy} onClick={() => decide('reject')}>
              Reject run
            </button>
          </div>
        </section>
      )}

      <h2>Payouts</h2>
      {payouts.length === 0 ? (
        <p className={styles.empty}>No sellers were due a payout.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Shop</th>
                <th scope="col">Amount</th>
                <th scope="col">To</th>
                <th scope="col">Status</th>
                <th scope="col">Attempts</th>
              </tr>
            </thead>
            <tbody>
              {payouts.map((p) => (
                <tr key={p.id}>
                  <td>{p.shop ? <Link to={`/admin/shops/${p.shop.id}`}>{p.shop.name}</Link> : 'Unknown shop'}</td>
                  <td>
                    {formatMoney(p.amountMinor, p.currency)}
                    <br />
                    <span className={styles.muted}>
                      {plural(p.orderCount ?? 0, 'order')}
                      {p.referralMinor > 0 ? ` · incl. referral credits ${formatMoney(p.referralMinor, p.currency)}` : ''}
                      {p.feeMinor ? ` · fee ${formatMoney(p.feeMinor, p.currency)}` : ''}
                    </span>
                  </td>
                  <td>
                    {p.bankName}, ending {p.accountLast4}
                  </td>
                  <td>
                    {PAYOUT_LABELS[p.status] ?? p.status}
                    {p.failureReason && <span className={styles.muted}> · {p.failureReason}</span>}
                    <PayoutActions payout={p} reload={load} />
                  </td>
                  <td>
                    {(p.attempts ?? []).length === 0
                      ? '—'
                      : p.attempts.map((a) => (
                          <div key={a.reference} className={styles.muted}>
                            {a.reference}: {a.status} ({formatDateTime(a.sentAt)})
                          </div>
                        ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Held sellers</h2>
      {held.length === 0 ? (
        <p className={styles.empty}>None.</p>
      ) : (
        <ul>
          {held.map((h, i) => (
            <li key={i}>
              {h.shop ? <Link to={`/admin/shops/${h.shop.id}`}>{h.shop.name}</Link> : 'Unknown shop'}: {formatMoney(h.amountMinor, h.currency)} · {h.reasonText ?? h.reason}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
