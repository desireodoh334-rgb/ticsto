import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDateTime } from '../../utils/money.js';
import ActionLog from './ActionLog.jsx';
import ReasonAction from './ReasonAction.jsx';
import styles from './Admin.module.css';

export default function AdminUserDetailPage() {
  const { id } = useParams();
  const [state, setState] = useState({ loading: true });
  const [done, setDone] = useState('');
  const load = useCallback(() => {
    api(`/admin/users/${id}`)
      .then((d) => setState(d))
      .catch((err) => setState({ error: errorText(err) }));
  }, [id]);
  useEffect(load, [load]);

  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;
  const u = state.user;

  return (
    <>
      <title>{`${u.name} · Accounts · TICSTO`}</title>
      <p>
        <Link to="/admin/users">← Back to accounts</Link>
      </p>
      <h1>{u.name}</h1>
      {done && <Alert variant="success" title={done} />}
      <dl className={styles.details}>
        <dt>Email</dt>
        <dd>{u.email}</dd>
        <dt>Role</dt>
        <dd>{u.role}</dd>
        <dt>Orders placed</dt>
        <dd>{u.orderCount ?? 0}</dd>
        <dt>Shop</dt>
        <dd>{u.shop ? <Link to={`/admin/shops/${u.shop.id}`}>{`${u.shop.name} (${u.shop.status})`}</Link> : '—'}</dd>
        <dt>Status</dt>
        <dd>{u.banned ? `Banned ${formatDateTime(u.bannedAt)}${u.banReason ? `: ${u.banReason}` : ''}` : 'Active'}</dd>
      </dl>

      {u.role !== 'admin' && (
        <section className={styles.review} aria-labelledby="ban">
          <h2 id="ban">{u.banned ? 'Unban account' : 'Ban account'}</h2>
          {u.banned ? (
            <ReasonAction
              path={`/admin/users/${u.id}/unban`}
              label="Unban account"
              hint="They can sign in again. Their shop stays suspended until you reinstate it."
              onDone={() => {
                setDone('Account unbanned.');
                load();
              }}
            />
          ) : (
            <ReasonAction
              path={`/admin/users/${u.id}/ban`}
              label="Ban account"
              busyLabel="Banning…"
              hint="They are signed out everywhere and can’t sign in. Their shop is suspended. Paid orders still go through."
              onDone={() => {
                setDone('Account banned.');
                load();
              }}
            />
          )}
        </section>
      )}

      <h2>Admin actions</h2>
      <ActionLog actions={state.actions} />
    </>
  );
}
