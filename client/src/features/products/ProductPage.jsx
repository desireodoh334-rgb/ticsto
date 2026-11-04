import { useEffect, useState } from 'react';
import { useCart } from '../../context/CartContext.jsx';
import { Link, useParams } from 'react-router';
import Container from '../../components/layout/Container.jsx';
import NotFoundPage from '../home/NotFoundPage.jsx';
import { api, errorText } from '../../api/client.js';
import { countryName } from '../../utils/countries.js';
import { imageUrl } from '../../utils/images.js';
import { formatUsd } from '../../utils/money.js';
import styles from './Products.module.css';
import ReviewList from '../reviews/ReviewList.jsx';
import ReportListing from './ReportListing.jsx';

export default function ProductPage() {
  const { id } = useParams();
  const [state, setState] = useState({ loading: true });
  const [selected, setSelected] = useState(0);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const cart = useCart();

  useEffect(() => {
    setState({ loading: true });
    setSelected(0);
    api(`/products/${encodeURIComponent(id)}`)
      .then((d) => setState({ product: d.product }))
      .catch((err) => setState({ status: err.status, error: errorText(err) }));
  }, [id]);

  if (state.status === 404) return <NotFoundPage />;
  const p = state.product;

  return (
    <Container>
      <div className={styles.page}>
        {state.loading && <p role="status">Loading…</p>}
        {state.error && <p>{state.error}</p>}
        {p && (
          <article className={styles.detail}>
            <title>{`${p.title} · TICSTO`}</title>
            <div className={styles.gallery}>
              <div className={styles.mainImage}>
                {p.images[selected] && <img src={imageUrl(p.images[selected].url, { width: 900 })} alt={p.images[selected].alt} />}
              </div>
              {p.images.length > 1 && (
                <ul className={styles.thumbs}>
                  {p.images.map((img, i) => (
                    <li key={img.url}>
                      <button type="button" aria-pressed={i === selected} aria-label={`Show photo ${i + 1} of ${p.images.length}`} onClick={() => setSelected(i)}>
                        <img src={imageUrl(img.url, { width: 120, height: 120, crop: 'fill' })} alt="" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              {p.category && (
                <p className={styles.breadcrumb}>
                  <Link to={`/products?category=${p.category.slug}`}>{p.category.name}</Link>
                </p>
              )}
              <h1>{p.title}</h1>
              <p className={styles.price}>{formatUsd(p.priceUsdCents)}</p>
              <p className={styles.stock}>{p.stock > 0 ? (p.stock <= 5 ? `Only ${p.stock} left` : 'In stock') : 'Out of stock'}</p>
              {p.stock > 0 && p.shop?.shippingFeeUsdCents != null && (
                <form
                  className={styles.addToCart}
                  onSubmit={(e) => {
                    e.preventDefault();
                    cart.add(p.id, qty);
                    setAdded(true);
                  }}
                >
                  <label htmlFor="qty">Quantity</label>
                  <select id="qty" value={qty} onChange={(e) => setQty(Number(e.target.value))}>
                    {Array.from({ length: Math.min(p.stock, 10) }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <button type="submit" className="btn btn-primary">
                    Add to cart
                  </button>
                </form>
              )}
              {added && (
                <p className={styles.added} role="status">
                  <span aria-hidden="true">✓ </span>Added to your cart. <Link to="/cart">View cart</Link>
                </p>
              )}
              {p.shop?.shippingFeeUsdCents == null && <p className={styles.cartNote}>This shop isn’t taking orders yet.</p>}
              {p.shop?.shippingFeeUsdCents != null && (
                <p className={styles.shippingNote}>
                  Shipping: {p.shop.shippingFeeUsdCents === 0 ? 'free' : `${formatUsd(p.shop.shippingFeeUsdCents)} per order from this shop`}
                </p>
              )}
              {p.shop && (
                <p>
                  Sold by <Link to={`/shops/${p.shop.slug}`}>{p.shop.name}</Link>, {countryName(p.shop.country)}
                </p>
              )}
              {p.description && (
                <>
                  <h2 className={styles.subheading}>Description</h2>
                  <p className={styles.description}>{p.description}</p>
                </>
              )}
            </div>
          </article>
        )}
        {state.product && <ReviewList path={`/products/${state.product.id}/reviews`} />}
        {state.product && <ReportListing productId={state.product.id} />}
      </div>
    </Container>
  );
}
