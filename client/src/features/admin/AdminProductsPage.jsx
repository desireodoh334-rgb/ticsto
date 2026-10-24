import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api, errorText } from '../../api/client.js';
import { imageUrl } from '../../utils/images.js';
import { formatUsd } from '../../utils/money.js';
import styles from './Admin.module.css';

const TABS = [
  { status: 'pending', label: 'Waiting for review' },
  { status: 'approved', label: 'Live' },
  { status: 'rejected', label: 'Changes requested' },
];

export default function AdminProductsPage() {
  const [params, setParams] = useSearchParams();
  const status = TABS.some((t) => t.status === params.get('status')) ? params.get('status') : 'pending';
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    setState({ loading: true });
    api(`/admin/products?status=${status}`)
      .then((d) => setState({ products: d.products }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [status]);

  return (
    <>
      <title>Product approvals · TICSTO</title>
      <h1>Product approvals</h1>
      <div className={styles.tabs} role="group" aria-label="Filter by status">
        {TABS.map((t) => (
          <button key={t.status} type="button" className={styles.tab} aria-pressed={status === t.status} onClick={() => setParams({ status: t.status })}>
            {t.label}
          </button>
        ))}
      </div>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.products?.length === 0 && <p className={styles.empty}>No products here.</p>}
      {state.products?.length > 0 && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Shop</th>
                <th scope="col">Category</th>
                <th scope="col">Price</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {state.products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className={styles.productCell}>
                      {p.images[0] && <img src={imageUrl(p.images[0].url, { width: 96, height: 96, crop: 'fill' })} alt="" />}
                      <Link to={`/admin/products/${p.id}`}>{p.title}</Link>
                    </div>
                  </td>
                  <td>{p.shop?.name}</td>
                  <td>{p.category?.name}</td>
                  <td>{formatUsd(p.priceUsdCents)}</td>
                  <td>
                    <StatusBadge status={p.status} label={p.status === 'approved' ? 'Live' : undefined} />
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
