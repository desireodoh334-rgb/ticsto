import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import Container from '../../components/layout/Container.jsx';
import NotFoundPage from '../home/NotFoundPage.jsx';
import { api } from '../../api/client.js';
import { countryName } from '../../utils/countries.js';
import styles from './ShopPage.module.css';

export default function ShopPage() {
  const { slug } = useParams();
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    setState({ loading: true });
    api(`/shops/${encodeURIComponent(slug)}`)
      .then((data) => setState({ shop: data.shop }))
      .catch((err) => setState({ status: err.status, error: err.message }));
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
            <p className={styles.products}>Products from this shop will appear here (roadmap step 4).</p>
          </>
        )}
      </div>
    </Container>
  );
}
