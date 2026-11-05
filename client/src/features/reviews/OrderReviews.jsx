import { useEffect, useState } from 'react';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate } from '../../utils/money.js';
import { StarInput, Stars } from './Stars.jsx';
import styles from './Reviews.module.css';

function ReviewForm({ orderId, item, onSaved, onCancel }) {
  const existing = item.review;
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [body, setBody] = useState(existing?.body ?? '');
  const [state, setState] = useState({});
  async function submit(e) {
    e.preventDefault();
    setState({ busy: true });
    try {
      if (existing) await api(`/reviews/${existing.id}`, { method: 'PUT', body: { rating, body } });
      else await api(`/orders/${orderId}/reviews`, { method: 'POST', body: { productId: item.productId, rating, body } });
      onSaved();
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }
  return (
    <form onSubmit={submit} noValidate className={styles.box}>
      {state.error && !state.fields && <Alert variant="error" title={state.error} />}
      <StarInput name={`rating-${item.productId}`} value={rating} onChange={setRating} error={state.fields?.rating} />
      <Field label="Your review (optional)" as="textarea" rows={3} maxLength={2000} value={body} error={state.fields?.body} onChange={(e) => setBody(e.target.value)} />
      <button type="submit" className="btn btn-primary" disabled={state.busy || !rating}>
        {existing ? 'Save changes' : 'Post review'}
      </button>{' '}
      {onCancel && (
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      )}
    </form>
  );
}

// Reviews on a completed order: one per product (decision 9.5).
export default function OrderReviews({ orderId }) {
  const [state, setState] = useState({ loading: true });
  const [editing, setEditing] = useState(null);
  const load = () =>
    api(`/orders/${orderId}/reviews`)
      .then((d) => setState(d))
      .catch(() => setState({ failed: true }));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);
  if (state.loading || state.failed) return null;
  const items = state.items ?? [];
  if (!state.canReviewUntil && !items.some((i) => i.review)) return null;

  return (
    <div className={styles.box}>
      <h3>Reviews</h3>
      {state.canReviewUntil && <p className={styles.meta}>You can review these until {formatDate(state.canReviewUntil)}.</p>}
      {items.map((item) => (
        <div key={item.productId}>
          <p>
            <strong>{item.title}</strong>
          </p>
          {item.review && editing !== item.productId && (
            <>
              {item.review.hidden ? (
                <p className={styles.meta}>Your review was hidden by TICSTO.</p>
              ) : (
                <>
                  <Stars rating={item.review.rating} />
                  {item.review.body && <p className={styles.body}>{item.review.body}</p>}
                  {item.review.canEditUntil && (
                    <button type="button" className="btn btn-secondary" onClick={() => setEditing(item.productId)}>
                      Edit review (until {formatDate(item.review.canEditUntil)})
                    </button>
                  )}
                </>
              )}
              {item.review.sellerReply && (
                <div className={styles.reply}>
                  <p className={styles.meta}>Reply from the seller</p>
                  <p className={styles.body}>{item.review.sellerReply.body}</p>
                </div>
              )}
            </>
          )}
          {(editing === item.productId || (!item.review && state.canReviewUntil)) && (
            <ReviewForm
              orderId={orderId}
              item={item}
              onCancel={item.review ? () => setEditing(null) : undefined}
              onSaved={() => {
                setEditing(null);
                load();
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}
