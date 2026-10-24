import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api, errorText } from '../../api/client.js';
import { countryName } from '../../utils/countries.js';
import styles from './Admin.module.css';

const TABS = [
  { status: 'pending', label: 'Waiting for review' },
  { status: 'approved', label: 'Approved' },
  { status: 'rejected', label: 'Changes requested' },
];

export default function AdminShopsPage() {
  const [params, setParams] = useSearchParams();
  const status = TABS.some((t) => t.status === params.get('status')) ? params.get('status') : 'pending';
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    setState({ loading: true });
    api(`/admin/shops?status=${status}`)
      .then((data) => setState({ shops: data.shops }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [status]);

  return (
    <>
      <title>Shop approvals · TICSTO</title>
      <h1>Shop approvals</h1>
      <div className={styles.tabs} role="group" aria-label="Filter by status">
        {TABS.map((t) => (
          <button
            key={t.status}
            type="button"
            className={styles.tab}
            aria-pressed={status === t.status}
            onClick={() => setParams({ status: t.status })}
          >
            {t.label}
          </button>
        ))}
      </div>

      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.shops?.length === 0 && <p className={styles.empty}>No shops here.</p>}
      {state.shops?.length > 0 && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Shop</th>
                <th scope="col">Owner</th>
                <th scope="col">Country</th>
                <th scope="col">Submitted</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {state.shops.map((shop) => (
                <tr key={shop.id}>
                  <td>
                    <Link to={`/admin/shops/${shop.id}`}>{shop.name}</Link>
                  </td>
                  <td>
                    {shop.owner?.name}
                    <br />
                    <span className={styles.muted}>{shop.owner?.email}</span>
                  </td>
                  <td>{countryName(shop.country)}</td>
                  <td>{shop.submittedAt ? new Date(shop.submittedAt).toLocaleDateString() : ''}</td>
                  <td>
                    <StatusBadge status={shop.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
