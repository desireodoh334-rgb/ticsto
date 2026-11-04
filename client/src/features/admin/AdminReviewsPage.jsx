import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate } from '../../utils/money.js';
import { Stars } from '../reviews/Stars.jsx';
import ReasonAction from './ReasonAction.jsx';
import styles from './Admin.module.css';

const TABS = [
  ['', 'All'],
  ['low', '1–2 stars'],
  ['hidden', 'Hidden'],
];

export default function AdminReviewsPage() {
  const [tab, setTab] = useState('');
  const [state, setState] = useState({ loading: true });
  const query = tab === 'hidden' ? '?status=hidden' : tab === 'low' ? '?status=visible&maxRating=2' : '';
  const load = () =>
    api(`/admin/reviews${query}`)
      .then((d) => setState({ reviews: d.reviews }))
      .catch((err) => setState({ error: errorText(err) }));
  useEffect(() => {
    setState({ loading: true });
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  const reviews = state.reviews ?? [];
  return (
    <>
      <title>Reviews · TICSTO</title>
      <h1>Reviews</h1>
      <div className={styles.tabs} role="group" aria-label="Filter reviews">
        {TABS.map(([value, label]) => (
          <button key={value} type="button" className={styles.tab} aria-pressed={tab === value} onClick={() => setTab(value)}>
            {label}
          </button>
        ))}
      </div>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.reviews && reviews.length === 0 && <p className={styles.empty}>None.</p>}
      <ul className={styles.plainList}>
        {reviews.map((r) => (
          <li key={r.id} className={styles.card}>
            <p>
              <Stars rating={r.rating} /> · {r.product?.title} · {r.shop ? <Link to={`/admin/shops/${r.shop.id}`}>{r.shop.name}</Link> : 'Unknown shop'}
            </p>
            <p className={styles.muted}>
              {r.buyer?.name} ({r.buyer?.email}) · {formatDate(r.createdAt)}
              {r.status === 'hidden' ? ` · hidden: ${r.hiddenReason ?? ''}` : ''}
            </p>
            {r.body && <p className={styles.preLine}>{r.body}</p>}
            {r.sellerReply && <p className={styles.muted}>Seller’s reply: {r.sellerReply.body}</p>}
            <ReasonAction
              path={`/admin/reviews/${r.id}/${r.status === 'hidden' ? 'show' : 'hide'}`}
              label={r.status === 'hidden' ? 'Show again' : 'Hide review'}
              hint={r.status === 'hidden' ? 'It counts in the ratings again.' : 'It leaves the ratings. The buyer sees “hidden by TICSTO”, not your reason.'}
              onDone={load}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
