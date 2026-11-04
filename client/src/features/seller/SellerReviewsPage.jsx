import { useEffect, useState } from 'react';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate } from '../../utils/money.js';
import { plural } from '../../utils/plural.js';
import { Stars } from '../reviews/Stars.jsx';
import reviewStyles from '../reviews/Reviews.module.css';
import styles from './Seller.module.css';

function ReplyForm({ review, onSaved }) {
  const [body, setBody] = useState(review.sellerReply?.body ?? '');
  const [state, setState] = useState({});
  async function submit(e) {
    e.preventDefault();
    setState({ busy: true });
    try {
      await api(`/seller/reviews/${review.id}/reply`, { method: 'PUT', body: { body } });
      setState({ saved: true });
      onSaved();
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }
  return (
    <form onSubmit={submit} noValidate>
      {state.error && !state.fields && <Alert variant="error" title={state.error} />}
      <Field
        label={review.sellerReply ? 'Your reply' : 'Reply publicly'}
        as="textarea"
        rows={2}
        maxLength={1000}
        hint="Buyers see your reply under the review. You can edit it for 7 days."
        value={body}
        error={state.fields?.body}
        onChange={(e) => setBody(e.target.value)}
      />
      <button type="submit" className="btn btn-secondary" disabled={state.busy}>
        {review.sellerReply ? 'Save reply' : 'Post reply'}
      </button>
    </form>
  );
}

export default function SellerReviewsPage() {
  const [state, setState] = useState({ loading: true });
  const load = () =>
    api('/seller/reviews')
      .then((d) => setState(d))
      .catch((err) => setState({ error: errorText(err) }));
  useEffect(() => {
    load();
  }, []);
  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;
  const reviews = state.reviews ?? [];
  return (
    <>
      <title>Reviews · TICSTO</title>
      <h1>Reviews</h1>
      {state.ratingCount > 0 && (
        <p>
          <Stars rating={state.ratingAvg} /> <strong>{state.ratingAvg}</strong> ({plural(state.ratingCount, 'review')})
        </p>
      )}
      {reviews.length === 0 && <p className={styles.note}>No reviews yet. Buyers can review a product once their order is completed.</p>}
      <ul className={styles.orderList}>
        {reviews.map((r) => (
          <li key={r.id} className={styles.orderCard}>
            <Stars rating={r.rating} />
            <p className={styles.note}>
              {r.reviewer} · {r.product?.title} · {formatDate(r.createdAt)}
              {r.hidden ? ' · hidden by TICSTO' : ''}
            </p>
            {r.body && <p className={reviewStyles.body}>{r.body}</p>}
            {r.canReply ? (
              <ReplyForm review={r} onSaved={load} />
            ) : (
              r.sellerReply && (
                <div className={reviewStyles.reply}>
                  <p className={styles.note}>Your reply · {formatDate(r.sellerReply.at)}</p>
                  <p className={reviewStyles.body}>{r.sellerReply.body}</p>
                </div>
              )
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
