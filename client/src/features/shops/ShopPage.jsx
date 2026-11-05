import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import Container from '../../components/layout/Container.jsx';
import NotFoundPage from '../home/NotFoundPage.jsx';
import { api, errorText } from '../../api/client.js';
import { countryName } from '../../utils/countries.js';
import ProductCard from '../products/ProductCard.jsx';
import productStyles from '../products/Products.module.css';
import styles from './ShopPage.module.css';
import ReviewList from '../reviews/ReviewList.jsx';

export default function ShopPage() {
  const { slug } = useParams();
  const [state, setState] = useState({ loading: true });

  const [products, setProducts] = useState(null);

  useEffect(() => {
    setState({ loading: true });
    setProducts(null);
    api(`/shops/${encodeURIComponent(slug)}`)
      .then((data) => setState({ shop: data.shop }))
      .catch((err) => setState({ status: err.status, error: errorText(err) }));
    api(`/products?shop=${encodeURIComponent(slug)}`)
      .then((data) => setProducts(data.products))
      .catch(() => setProducts([]));
  }, [slug]);

  if (state.status === 404) return <NotFoundPage />;

  return (
    <Container>
      <div className={styles.page}>
        {state.loading && <p role="status">Loading…</p>}
        {state.error && <p>{state.error}</p>}
        {state.shop && (
          <>
            <title>{`${state.shop.name} · TICSTO`}</title>
            <h1>{state.shop.name}</h1>
            <p className={styles.meta}>
              {countryName(state.shop.country)} · On TICSTO since{' '}
              {new Date(state.shop.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </p>
            {state.shop.description && <p className={styles.description}>{state.shop.description}</p>}
            <h2 className={styles.productsHeading}>Products</h2>
            {products?.length === 0 && <p className={styles.products}>No products yet.</p>}
            {products?.length > 0 && (
              <ul className={productStyles.grid}>
                {products.map((p) => (
                  <ProductCard key={p.id} product={{ ...p, shop: undefined }} />
                ))}
              </ul>
            )}
            <ReviewList path={`/shops/${state.shop.slug}/reviews`} showProduct />
          </>
        )}
      </div>
    </Container>
  );
}
