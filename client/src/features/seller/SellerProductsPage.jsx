import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api, errorText } from '../../api/client.js';
import { imageUrl } from '../../utils/images.js';
import { formatUsd } from '../../utils/money.js';
import styles from './Seller.module.css';

export default function SellerProductsPage() {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    api('/seller/products')
      .then((d) => setState({ products: d.products }))
      .catch((err) => setState({ error: errorText(err) }));
  }, []);

  return (
    <>
      <title>Products · TICSTO</title>
      <div className={styles.titleRow}>
        <h1>Products</h1>
        <Link to="/seller/products/new" className="btn btn-primary">
          Add a product
        </Link>
      </div>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.products?.length === 0 && <p>You haven’t added any products yet.</p>}
      {state.products?.length > 0 && (
        <ul className={styles.productList}>
          {state.products.map((p) => (
            <li key={p.id}>
              <div className={styles.thumb}>{p.images[0] && <img src={imageUrl(p.images[0].url, { width: 120, height: 120, crop: 'fill' })} alt="" />}</div>
              <div>
                <Link to={`/seller/products/${p.id}`} className={styles.productTitle}>
                  {p.title}
                </Link>
                <span className={styles.productMeta}>
                  {formatUsd(p.priceUsdCents)} · {p.stock} in stock · {p.category.name}
                </span>
              </div>
              <StatusBadge status={p.status} label={p.status === 'approved' ? 'Live' : undefined} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
