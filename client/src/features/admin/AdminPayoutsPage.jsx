import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import { formatMoney } from '../../utils/money.js';
import { plural } from '../../utils/plural.js';
import styles from './Admin.module.css';

export const RUN_LABELS = { awaiting_approval: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected' };
export const PAYOUT_LABELS = {
  awaiting_approval: 'Waiting for approval',
  processing: 'Sent, waiting for Flutterwave',
  paid: 'Paid',
  failed: 'Failed',
  unknown: 'Unknown: check the Flutterwave dashboard',
  cancelled: 'Cancelled',
};
const REVIEW_REASONS = { name_mismatch: 'Account name doesn’t match the seller', changed: 'Seller changed the account' };
// The bank's account name compared with the legal name on the seller's ID.
const NAME_MATCH = {
  match: { label: 'Name matches ID', className: styles.badgeGood },
  partial: { label: 'Partial name match', className: styles.badgeWarn },
  mismatch: { label: 'Name doesn’t match ID', className: styles.badgeBad },
  // No name came back from the bank: never treated as a match.
  unchecked: { label: 'Not checked', className: styles.badgeWarn },
};

export function NameMatchBadge({ result }) {
  const m = NAME_MATCH[result] ?? NAME_MATCH.unchecked;
  return <span className={`${styles.badge} ${m.className}`}>{m.label}</span>;
}

// Approve button; when the names don't fully match, a typed reason first.
function ApproveAccount({ account, busy, act, state }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const path = `/admin/shops/${account.shop.id}/payout-account/approve`;
  const mine = state.key === account.shop.id;
  if (!account.needsReason) {
    return (
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => act(account.shop.id, path)}>
        Approve account
      </button>
    );
  }
  if (!open) {
    return (
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setOpen(true)}>
        Approve with a reason
      </button>
    );
  }
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        act(account.shop.id, path, { reason });
      }}
    >
      <Field
        label="Why approve it anyway?"
        hint={account.nameMatch === 'unchecked' ? 'The bank didn’t return a name. Say how you checked the account (at least 10 characters).' : 'At least 10 characters.'}
        as="textarea"
        rows={2}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={mine ? state.fields?.reason : undefined}
      />
      <button type="submit" className="btn btn-primary" disabled={busy}>
        Approve account
      </button>{' '}
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}

export function SwitchNotice({ enabled }) {
  return enabled ? (
    <Alert variant="warning" title="Payouts are ON (test mode).">
      <p>Approving a run sends Flutterwave test transfers.</p>
    </Alert>
  ) : (
    <Alert variant="warning" title="Payouts are OFF.">
      <p>Runs can be created and reviewed, but nothing is sent. To send test transfers, set PAYOUTS_ENABLED=true in server/.env and restart the server.</p>
    </Alert>
  );
}

// An action button with its own busy and error state.
function useAction(reload) {
  const [state, setState] = useState({});
  const run = async (key, path, body) => {
    setState({ busy: key });
    try {
      await api(path, { method: 'POST', ...(body && { body }) });
      setState({});
      reload();
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields, key });
    }
  };
  return [state, run];
}

function UnknownForm({ payout, onDone }) {
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const [state, act] = useAction(onDone);
  return (
    <div className={styles.reject}>
      <p>
        Look up reference <strong>{payout.attempts.at(-1)?.reference}</strong> in the Flutterwave dashboard (Transfers), then record what it shows.
      </p>
      {state.error && !state.fields && <Alert variant="error" title={state.error} />}
      <Field label="What does the dashboard show?" as="select" value={outcome} onChange={(e) => setOutcome(e.target.value)} error={state.fields?.outcome}>
        <option value="">Choose</option>
        <option value="paid">Successful: the seller was paid</option>
        <option value="failed">Not there, or failed: nothing was sent</option>
      </Field>
      <Field label="Note" as="textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} error={state.fields?.note} />
      <button type="button" className="btn btn-secondary" disabled={!!state.busy} onClick={() => act('resolve', `/admin/payouts/${payout.id}/resolve`, { outcome, note })}>
        Save
      </button>
    </div>
  );
}

export function PayoutActions({ payout, reload }) {
  const [state, act] = useAction(reload);
  if (payout.status === 'unknown') return <UnknownForm payout={payout} onDone={reload} />;
  if (payout.status !== 'failed') return null;
  return (
    <>
      {state.error && <Alert variant="error" title={state.error} />}
      <button type="button" className="btn btn-secondary" disabled={!!state.busy} onClick={() => act('retry', `/admin/payouts/${payout.id}/retry`)}>
        {state.busy ? 'Sending…' : 'Retry'}
      </button>
    </>
  );
}

export default function AdminPayoutsPage() {
  const [state, setState] = useState({ loading: true });
  const load = () =>
    api('/admin/payouts')
      .then((d) => setState(d))
      .catch((err) => setState({ error: errorText(err) }));
  useEffect(() => {
    load();
  }, []);
  const [action, act] = useAction(load);

  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;
  const runs = state.runs ?? [];
  const attention = state.needsAttention ?? [];
  const accounts = state.accountsToReview ?? [];

  return (
    <>
      <title>Payouts · TICSTO</title>
      <h1>Payouts</h1>
      <SwitchNotice enabled={state.enabled} />
      <p className={styles.muted}>
        A run is created every day for sellers owed at least {formatMoney(state.minimumMinor, 'NGN')}. Nothing is sent until you approve it.
      </p>

      <section aria-labelledby="accounts">
        <h2 id="accounts">Payout accounts to review</h2>
        {action.error && !action.fields && <Alert variant="error" title={action.error} />}
        {accounts.length === 0 ? (
          <p className={styles.empty}>None.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Shop</th>
                  <th scope="col">Why</th>
                  <th scope="col">Account</th>
                  <th scope="col">Name check</th>
                  <th scope="col">
                    <span className="visually-hidden">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.shop.id}>
                    <td>
                      <Link to={`/admin/shops/${a.shop.id}`}>{a.shop.name}</Link>
                    </td>
                    <td>{REVIEW_REASONS[a.reason] ?? a.reason}</td>
                    <td>
                      {a.bankName}, ending {a.accountLast4}
                      <br />
                      <span className={styles.muted}>Given as {a.accountName}</span>
                    </td>
                    <td>
                      <NameMatchBadge result={a.nameMatch} />
                      <br />
                      <span className={styles.muted}>At the bank: {a.resolvedName || '—'}</span>
                      <br />
                      <span className={styles.muted}>On the ID: {a.idName || '—'}</span>
                    </td>
                    <td>
                      <ApproveAccount account={a} busy={!!action.busy} act={act} state={action} />
                      {a.nameMatch !== 'match' && (
                        <p>
                          <button type="button" className="btn btn-secondary" disabled={!!action.busy} onClick={() => act(`recheck-${a.shop.id}`, `/admin/shops/${a.shop.id}/payout-account/recheck`)}>
                            {action.busy === `recheck-${a.shop.id}` ? 'Checking…' : 'Re-check name'}
                          </button>
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={styles.muted}>Check the name at the bank against the seller’s ID (open the shop) before approving. A partial or mismatched name needs a reason, which goes to the admin action log.</p>
      </section>

      <section aria-labelledby="attention">
        <h2 id="attention">Payouts that need you</h2>
        {attention.length === 0 ? (
          <p className={styles.empty}>None.</p>
        ) : (
          <ul className={styles.plainList}>
            {attention.map((p) => (
              <li key={p.id} className={styles.card}>
                <p>
                  <strong>{p.shop?.name ?? 'Unknown shop'}</strong>: {formatMoney(p.amountMinor, p.currency)} · {PAYOUT_LABELS[p.status]}
                  {p.failureReason && <span className={styles.muted}> · {p.failureReason}</span>}
                </p>
                <PayoutActions payout={p} reload={load} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="runs">
        <h2 id="runs">Payout runs</h2>
        {action.error && <Alert variant="error" title={action.error} />}
        <button type="button" className="btn btn-secondary" disabled={!!action.busy} onClick={() => act('create', '/admin/payouts/runs')}>
          {action.busy === 'create' ? 'Creating…' : 'Create today’s run now'}
        </button>
        {runs.length === 0 ? (
          <p className={styles.empty}>No runs yet.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Status</th>
                  <th scope="col">Payouts</th>
                  <th scope="col">Total</th>
                  <th scope="col">Held sellers</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link to={`/admin/payouts/runs/${r.id}`}>{r.day}</Link>
                    </td>
                    <td>{RUN_LABELS[r.status] ?? r.status}</td>
                    <td>{plural(r.payoutCount ?? 0, 'payout')}</td>
                    <td>{r.payoutCount ? formatMoney(r.totalMinor, r.currency) : '—'}</td>
                    <td>{r.heldCount ?? 0}</td>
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

