import { useEffect, useState } from 'react';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api } from '../../api/client.js';
import { formatMoney, formatUsd } from '../../utils/money.js';
import styles from './Admin.module.css';

// For now: orders that need an admin, e.g. a payment that arrived after the
// held stock sold out. The full order list comes in step 7.
export default function AdminOrdersPage() {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    api('/admin/orders/flagged')
      .then((d) => setState({ orders: d.orders }))
      .catch((err) => setState({ error: err.message }));
  }, []);

  return (
    <>
      <title>Orders · TICSTO</title>
      <h1>Orders</h1>
      <h2>Needs attention</h2>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.orders?.length === 0 && <p className={styles.empty}>Nothing needs attention.</p>}
      {state.orders?.length > 0 && (
        <>
          <Alert variant="warning" title={`${state.orders.length} order${state.orders.length > 1 ? 's need' : ' needs'} attention.`}>
            <p>
              <strong>Refund needed</strong>: the buyer paid, but the items had sold out. <strong>Payment mismatch</strong>: Flutterwave received less than the order total, or a
              different currency, so the order wasn’t marked paid. Handle both manually in the Flutterwave dashboard for now.
            </p>
          </Alert>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Buyer</th>
                  <th scope="col">Shop</th>
                  <th scope="col">Total</th>
                  <th scope="col">Reason</th>
                </tr>
              </thead>
              <tbody>
                {state.orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      {o.orderNumber} <StatusBadge status={o.status} />
                    </td>
                    <td>
                      {o.buyer?.name}
                      <br />
                      <span className={styles.muted}>{o.buyer?.email}</span>
                    </td>
                    <td>{o.shop?.name}</td>
                    <td>{o.charge && o.charge.currency !== 'USD' ? formatMoney(o.charge.totalMinor, o.charge.currency) : formatUsd(o.totalCents)}
                      {o.charge?.testRate && <span className={styles.muted}> (TEST RATE)</span>}
                    </td>
                    <td>{o.flags.map((f) => `${f.type === 'payment_mismatch' ? 'Payment mismatch' : 'Refund needed'}: ${f.reason}`).join(' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className={styles.muted}>The full order list comes in roadmap step 7.</p>
    </>
  );
}
