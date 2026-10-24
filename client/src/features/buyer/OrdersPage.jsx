import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api, errorText } from '../../api/client.js';
import { formatMoney, formatUsd } from '../../utils/money.js';
import styles from './Account.module.css';
import { plural } from '../../utils/plural.js';

export default function OrdersPage() {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    api('/orders/mine')
      .then((d) => setState({ orders: d.orders }))
      .catch((err) => setState({ error: errorText(err) }));
  }, []);

  return (
    <>
      <title>My orders · TICSTO</title>
      <h1>My orders</h1>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.orders?.length === 0 && (
        <p>
          You haven’t ordered anything yet. <Link to="/products">Start shopping</Link>
        </p>
      )}
      {state.orders?.length > 0 && (
        <ul className={styles.orders}>
          {state.orders.map((o) => (
            <li key={o.id}>
              <div>
                <Link to={`/checkout/${o.checkoutId}`} className={styles.orderNumber}>
                  {o.orderNumber}
                </Link>
                <span className={styles.muted}>
                  {new Date(o.createdAt).toLocaleDateString()} · {o.shop?.name} · {plural(o.items.reduce((n, i) => n + i.qty, 0), 'item')}
                </span>
              </div>
              <span className={styles.orderTotal}>{o.charge && o.charge.currency !== 'USD' ? formatMoney(o.charge.totalMinor, o.charge.currency) : formatUsd(o.totalCents)}
                {o.charge?.testRate && <span className={styles.muted}> (TEST RATE)</span>}
              </span>
              <StatusBadge status={o.status} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
