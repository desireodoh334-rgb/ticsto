import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate } from '../../utils/money.js';
import { plural } from '../../utils/plural.js';
import ReasonAction from './ReasonAction.jsx';
import styles from './Admin.module.css';

const REASONS = { counterfeit: 'Counterfeit', prohibited_item: 'Not allowed', misleading: 'Misleading', offensive: 'Offensive', scam: 'Scam', other: 'Other' };

function Reports({ productId }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    api(`/admin/reports/products/${productId}`)
      .then((d) => setState({ reports: d.reports }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [productId]);
  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;
  return (
    <ul>
      {state.reports.map((r) => (
        <li key={r.id}>
          <strong>{REASONS[r.reason] ?? r.reason}</strong> · {r.reporter?.name} ({r.reporter?.email}) · {formatDate(r.createdAt)} · {r.status}
          {r.details && <div className={styles.preLine}>{r.details}</div>}
        </li>
      ))}
    </ul>
  );
}

function ActionForm({ item, onDone }) {
  const [suspend, setSuspend] = useState(false);
  return (
    <>
      <label className={styles.checkbox}>
        <input type="checkbox" checked={suspend} onChange={(e) => setSuspend(e.target.checked)} disabled={item.shop?.status !== 'approved'} />
        Also suspend the shop
      </label>
      <ReasonAction
        path={`/admin/reports/products/${item.product.id}/action`}
        body={{ suspendShop: suspend }}
        label="Send the product back to the seller"
        hint="The seller sees this reason and must fix the listing and send it for review again."
        onDone={onDone}
      />
    </>
  );
}

export default function AdminReportsPage() {
  const [state, setState] = useState({ loading: true });
  const [open, setOpen] = useState(null);
  const load = () =>
    api('/admin/reports')
      .then((d) => setState({ products: d.products }))
      .catch((err) => setState({ error: errorText(err) }));
  useEffect(() => {
    load();
  }, []);
  const done = () => {
    setOpen(null);
    load();
  };
  const products = state.products ?? [];
  return (
    <>
      <title>Listing reports · TICSTO</title>
      <h1>Listing reports</h1>
      <p className={styles.muted}>Products with open reports, most-reported first. Listings are never hidden automatically.</p>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.products && products.length === 0 && <p className={styles.empty}>No open reports.</p>}
      <ul className={styles.plainList}>
        {products.map((item) => (
          <li key={item.product.id} className={styles.card}>
            <p>
              <Link to={`/admin/products/${item.product.id}`}>{item.product.title}</Link> · {item.shop ? <Link to={`/admin/shops/${item.shop.id}`}>{item.shop.name}</Link> : 'Unknown shop'} ·{' '}
              <strong>{plural(item.count, 'report')}</strong>
            </p>
            <p className={styles.muted}>
              {Object.entries(item.reasons)
                .map(([r, n]) => `${REASONS[r] ?? r} × ${n}`)
                .join(', ')}{' '}
              · first {formatDate(item.firstReportedAt)}
            </p>
            <button type="button" className="btn btn-secondary" aria-expanded={open === item.product.id} onClick={() => setOpen(open === item.product.id ? null : item.product.id)}>
              {open === item.product.id ? 'Close' : 'Review'}
            </button>
            {open === item.product.id && (
              <>
                <Reports productId={item.product.id} />
                <h3>Dismiss the reports</h3>
                <ReasonAction path={`/admin/reports/products/${item.product.id}/dismiss`} label="Dismiss" hint="Nothing changes for the listing." onDone={done} />
                <h3>Or take action</h3>
                <ActionForm item={item} onDone={done} />
              </>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
