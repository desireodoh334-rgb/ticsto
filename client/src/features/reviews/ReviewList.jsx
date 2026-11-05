import { useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { formatDate } from '../../utils/money.js';
import { plural } from '../../utils/plural.js';
import { Stars } from './Stars.jsx';
import styles from './Reviews.module.css';

// Public reviews for a product or a shop (`path`: /products/:id/reviews or
// /shops/:slug/reviews), newest first, 20 at a time.
export default function ReviewList({ path, showProduct = false, headingLevel = 2 }) {
  const [state, setState] = useState({ loading: true, reviews: [] });
  const [page, setPage] = useState(1);
  useEffect(() => {
    api(`${path}?page=${page}`)
      .then((d) => setState((s) => ({ ...d, reviews: page === 1 ? d.reviews : [...s.reviews, ...d.reviews] })))
      .catch(() => setState({ failed: true, reviews: [] }));
  }, [path, page]);
  const Heading = `h${headingLevel}`;
  if (state.failed) return null;
  return (
    <section aria-label="Reviews">
      <Heading>Reviews</Heading>
      {state.ratingCount > 0 ? (
        <p className={styles.summary}>
          <Stars rating={state.ratingAvg} /> <strong>{state.ratingAvg}</strong> <span className={styles.meta}>({plural(state.ratingCount, 'review')})</span>
        </p>
      ) : (
        !state.loading && <p className={styles.meta}>No reviews yet. Buyers can review a product after their order is completed.</p>
      )}
      <ul className={styles.list}>
        {state.reviews.map((r) => (
          <li key={r.id} className={styles.review}>
            <Stars rating={r.rating} />
            <p className={styles.meta}>
              {r.reviewer} · {formatDate(r.createdAt)}
              {r.edited ? ' · edited' : ''}
              {showProduct && r.product ? ` · ${r.product.title}` : ''}
            </p>
            {r.body && <p className={styles.body}>{r.body}</p>}
            {r.sellerReply && (
              <div className={styles.reply}>
                <p className={styles.meta}>Reply from the seller · {formatDate(r.sellerReply.at)}</p>
                <p className={styles.body}>{r.sellerReply.body}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
      {state.total > state.reviews.length && (
        <button type="button" className="btn btn-secondary" onClick={() => setPage((p) => p + 1)}>
          Show more reviews
        </button>
      )}
    </section>
  );
}
