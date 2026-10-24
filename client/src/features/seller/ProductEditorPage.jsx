import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api, errorText } from '../../api/client.js';
import { centsToInput } from '../../utils/money.js';
import { useForm } from '../auth/useForm.js';
import ProductImages from './ProductImages.jsx';
import styles from './Seller.module.css';

function ProductForm({ product, categories, onSaved }) {
  const { bind, submit, submitting, formError } = useForm({
    title: product?.title ?? '',
    description: product?.description ?? '',
    category: product?.category.id ?? '',
    price: centsToInput(product?.priceUsdCents),
    stock: product ? String(product.stock) : '1',
    sku: product?.sku ?? '',
  });
  const live = product?.status === 'approved';

  async function onSubmit(e) {
    e.preventDefault();
    const result = await submit((values) =>
      product ? api(`/seller/products/${product.id}`, { method: 'PATCH', body: values }) : api('/seller/products', { method: 'POST', body: values })
    );
    if (result) onSaved(result);
  }

  return (
    <form onSubmit={onSubmit} noValidate className={styles.fieldset}>
      <h2 className={styles.sectionTitle}>Details</h2>
      {formError && <Alert variant="error" title={formError} />}
      {live && (
        <p className={styles.note}>
          Changing the title, description, category or photos sends this product back for review, and it’s hidden until approved. Price and stock changes go live straight away.
        </p>
      )}
      <Field label="Title" required maxLength={150} {...bind('title')} />
      <Field label="Description (optional)" as="textarea" rows={6} maxLength={5000} hint="Size, material, condition, what’s in the box." {...bind('description')} />
      <Field label="Category" as="select" required {...bind('category')}>
        <option value="">Choose a category</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Field>
      <div className={styles.row}>
        <Field label="Price (US$)" inputMode="decimal" hint="Buyers see this in US dollars, e.g. 12.50." required {...bind('price')} />
        <Field label="Stock" type="number" min={0} step={1} required {...bind('stock')} />
      </div>
      <Field label="SKU (optional)" hint="Your own reference code." maxLength={60} {...bind('sku')} />
      <button type="submit" className="btn btn-primary" disabled={submitting}>
        {submitting ? 'Saving…' : product ? 'Save changes' : 'Save and add photos'}
      </button>
    </form>
  );
}

export default function ProductEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [categories, setCategories] = useState([]);
  const [state, setState] = useState({ loading: !!id });
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const product = state.product;

  useEffect(() => {
    api('/products/categories').then((d) => setCategories(d.categories)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) return setState({});
    setState({ loading: true });
    api(`/seller/products/${id}`)
      .then((d) => setState({ product: d.product }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [id]);

  async function action(path, message, method = 'POST') {
    setBusy(true);
    setNotice(null);
    try {
      const data = await api(`/seller/products/${product.id}${path}`, { method });
      if (method === 'DELETE') return navigate('/seller/products');
      setState({ product: data.product });
      setNotice({ variant: 'success', message });
    } catch (err) {
      setNotice({ variant: 'error', message: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;

  return (
    <div className={styles.form}>
      <title>{`${product ? product.title : 'Add a product'} · TICSTO`}</title>
      <p>
        <Link to="/seller/products">← All products</Link>
      </p>
      <h1 className={styles.titleRow}>
        {product ? product.title : 'Add a product'}
        {product && <StatusBadge status={product.status} label={product.status === 'approved' ? 'Live' : undefined} />}
      </h1>

      {notice && <Alert variant={notice.variant} title={notice.message} />}
      {product?.status === 'rejected' && (
        <Alert variant="error" title="This product needs changes before it can go live.">
          <p>{product.rejectionReason}</p>
        </Alert>
      )}
      {product?.status === 'pending' && <Alert variant="warning" title="Waiting for review. Buyers can’t see it until it’s approved." />}

      <ProductForm
        key={product?.id ?? 'new'}
        product={product}
        categories={categories}
        onSaved={(data) => {
          if (!product) return navigate(`/seller/products/${data.product.id}`, { replace: true });
          setState({ product: data.product });
          setNotice({ variant: 'success', message: data.sentForReview ? 'Saved. The product was sent back for review.' : 'Saved.' });
        }}
      />

      {product && (
        <ProductImages
          product={product}
          onChange={(p) => {
            setState({ product: p });
            setNotice(p.status === 'pending' && product.status === 'approved' ? { variant: 'warning', message: 'Photos changed, so the product was sent back for review.' } : null);
          }}
        />
      )}

      {product && (
        <div className={styles.actionsRow}>
          {['draft', 'rejected', 'archived'].includes(product.status) && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => action('/submit', 'Sent for review.')}>
              Send for review
            </button>
          )}
          {['approved', 'pending', 'rejected'].includes(product.status) && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => action('/archive', 'Archived. Buyers can’t see it now.')}>
              Archive
            </button>
          )}
          {product.status === 'draft' && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => window.confirm('Delete this draft?') && action('', '', 'DELETE')}>
              Delete draft
            </button>
          )}
        </div>
      )}
    </div>
  );
}
