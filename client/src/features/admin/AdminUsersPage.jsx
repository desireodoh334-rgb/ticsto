import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate } from '../../utils/money.js';
import styles from './Admin.module.css';

export default function AdminUsersPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const banned = params.get('banned') === '1';
  const [draft, setDraft] = useState(q);
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    const qs = new URLSearchParams({ ...(q && { q }), ...(banned && { banned: '1' }) }).toString();
    api(`/admin/users${qs ? `?${qs}` : ''}`)
      .then((d) => setState({ users: d.users }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [q, banned]);

  return (
    <>
      <title>Accounts · TICSTO</title>
      <h1>Accounts</h1>
      <form
        className={styles.filters}
        onSubmit={(e) => {
          e.preventDefault();
          setParams({ ...(draft.trim() && { q: draft.trim() }), ...(banned && { banned: '1' }) });
        }}
      >
        <label>
          Search
          <input type="search" placeholder="Name or email" value={draft} onChange={(e) => setDraft(e.target.value)} />
        </label>
        <label className={styles.checkbox}>
          <input type="checkbox" checked={banned} onChange={(e) => setParams({ ...(q && { q }), ...(e.target.checked && { banned: '1' }) })} />
          Banned only
        </label>
        <div className={styles.filterButtons}>
          <button type="submit" className="btn btn-primary">
            Search
          </button>
        </div>
      </form>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.users?.length === 0 && <p className={styles.empty}>No accounts match.</p>}
      {state.users?.length > 0 && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Role</th>
                <th scope="col">Shop</th>
                <th scope="col">Joined</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {state.users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <Link to={`/admin/users/${u.id}`}>{u.name}</Link>
                    <br />
                    <span className={styles.muted}>{u.email}</span>
                  </td>
                  <td>{u.role}</td>
                  <td>{u.shop ? `${u.shop.name} (${u.shop.status})` : '—'}</td>
                  <td>{formatDate(u.createdAt)}</td>
                  <td>{u.banned ? <strong>Banned</strong> : 'Active'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
