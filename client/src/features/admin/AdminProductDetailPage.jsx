import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api, errorText } from '../../api/client.js';
import { imageUrl } from '../../utils/images.js';
import { formatUsd } from '../../utils/money.js';
import styles from './Admin.module.css';

export default function AdminProductDetailPage() {
  const { id } = useParams();
  const [state, setState] = useState({ loading: true });
  const [reason, setReason] = useState('');
  const [action, setAction] = useState({});

  const load = useCallback(() => {
    api(`/admin/products/${id}`)
      .then((d) => setState({ product: d.product }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [id]);
  useEffect(load, [load]);

  async function review(kind) {
    setAction({ busy: kind });
    try {
      await api(`/admin/products/${id}/${kind}`, { method: 'POST', body: kind === 'reject' ? { reason } : {} });
      setAction({ done: kind === 'approve' ? 'Product approved. It’s now live.' : 'Changes requested. The seller will see your reason.' });
      setReason('');
      load();
    } catch (err) {
      setAction({ error: errorText(err), fields: err.fields });
    }
  }

  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;
  const p = state.product;

  return (
    <>
      <title>{`${p.title} · Product approvals · TICSTO`}</title>
      <p>
        <Link to="/admin/products">← Back to product approvals</Link>
      </p>
      <h1 className={styles.heading}>
        {p.title} <StatusBadge status={p.status} label={p.status === 'approved' ? 'Live' : undefined} />
      </h1>
      {action.done && <Alert variant="success" title={action.done} />}

      <div className={styles.columns}>
        <section aria-labelledby="details">
          <h2 id="details">Details</h2>
          <dl className={styles.details}>
            <dt>Shop</dt>
            <dd>
              {p.shop?.name} {p.shop?.status !== 'approved' && <StatusBadge status={p.shop?.status} />}
            </dd>
            <dt>Category</dt>
            <dd>{p.category?.name}</dd>
            <dt>Price</dt>
            <dd>{formatUsd(p.priceUsdCents)}</dd>
            <dt>Stock</dt>
            <dd>{p.stock}</dd>
            {p.sku && (
              <>
                <dt>SKU</dt>
                <dd>{p.sku}</dd>
              </>
            )}
            <dt>Description</dt>
            <dd className={styles.preLine}>{p.description || '—'}</dd>
            {p.rejectionReason && (
              <>
                <dt>Last reason given</dt>
                <dd>{p.rejectionReason}</dd>
              </>
            )}
          </dl>
        </section>
        <section aria-labelledby="photos">
          <h2 id="photos">Photos ({p.images.length})</h2>
          <ul className={styles.photoList}>
            {p.images.map((img, i) => (
              <li key={img.url}>
                <a href={imageUrl(img.url, { width: 1600 })} target="_blank" rel="noreferrer">
                  <img src={imageUrl(img.url, { width: 300, height: 300, crop: 'fill' })} alt={`Photo ${i + 1} of ${p.title}`} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {p.status === 'pending' && (
        <section className={styles.review} aria-labelledby="decision">
          <h2 id="decision">Decision</h2>
          {action.error && <Alert variant="error" title={action.error} />}
          <p>Check the photos match the title, the item is allowed, and the price looks right.</p>
          <button type="button" className="btn btn-primary" disabled={!!action.busy} onClick={() => review('approve')}>
            {action.busy === 'approve' ? 'Approving…' : 'Approve product'}
          </button>
          <div className={styles.reject}>
            <Field
              label="Reason for requesting changes"
              as="textarea"
              rows={3}
              hint="The seller sees this. Say what to fix."
              value={reason}
              error={action.fields?.reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <button type="button" className="btn btn-secondary" disabled={!!action.busy} onClick={() => review('reject')}>
              {action.busy === 'reject' ? 'Sending…' : 'Request changes'}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
