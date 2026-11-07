import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate, formatDateTime, formatMoney, formatUsd } from '../../utils/money.js';
import OrderRefunds from './OrderRefunds.jsx';
import styles from './Admin.module.css';
import { escrowText, flagText, flagsOf, isPaid, NO_PAYMENT, personText, totalText } from './orderDisplay.js';
import { plural } from '../../utils/plural.js';

// Orders that need an admin (refund needed, payment mismatch), then every
// order with filters, and one order's history and ledger.
export default function AdminOrdersPage() {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    api('/admin/orders/flagged')
      .then((d) => setState({ orders: d.orders }))
      .catch((err) => setState({ error: errorText(err) }));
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
                      {personText(o.buyer, 'Unknown buyer').name}
                      <br />
                      <span className={styles.muted}>{personText(o.buyer).email}</span>
                    </td>
                    <td>{o.shop?.name ?? 'Unknown shop'}</td>
                    <td>
                      {totalText(o)}
                      {o.charge?.testRate && <span className={styles.muted}> (TEST RATE)</span>}
                    </td>
                    <td>{flagsOf(o).map(flagText).join(' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <AllOrders />
    </>
  );
}

const STATUS_OPTIONS = [
  ['', 'Any status'],
  ['pending_payment', 'Awaiting payment'],
  ['paid', 'Paid'],
  ['shipped', 'Shipped'],
  ['completed', 'Completed'],
  ['disputed', 'Problem reported'],
  ['cancelled', 'Cancelled'],
  ['refunded', 'Refunded'],
];
const ESCROW_OPTIONS = [
  ['', 'Any escrow'],
  ['pending', 'Not paid yet'],
  ['held', 'Held'],
  ['frozen', 'Frozen (dispute)'],
  ['released', 'Released'],
  ['refunded', 'Refunded'],
];
const FILTER_KEYS = ['status', 'escrow', 'q', 'from', 'to', 'flagged', 'page'];


function AllOrders() {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? '']));
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const [draft, setDraft] = useState(filters);
  const [state, setState] = useState({ loading: true });
  const [open, setOpen] = useState(null);

  useEffect(() => {
    setState((s) => ({ ...s, loading: true }));
    api(`/admin/orders${query ? `?${query}` : ''}`)
      .then((d) => setState(d))
      .catch((err) => setState({ error: errorText(err) }));
  }, [query]);

  const apply = (next) => setParams(Object.fromEntries(Object.entries(next).filter(([k, v]) => v && FILTER_KEYS.includes(k))));
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.type === 'checkbox' ? (e.target.checked ? '1' : '') : e.target.value });
  const pages = state.total ? Math.ceil(state.total / state.pageSize) : 1;
  const page = state.page ?? 1;

  return (
    <section aria-labelledby="all-orders">
      <h2 id="all-orders">All orders</h2>
      <form
        className={styles.filters}
        onSubmit={(e) => {
          e.preventDefault();
          apply({ ...draft, page: '' });
        }}
      >
        <label>
          Search
          <input type="search" placeholder="Order number, buyer email or shop" value={draft.q} onChange={set('q')} />
        </label>
        <label>
          Status
          <select value={draft.status} onChange={set('status')}>
            {STATUS_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          Escrow
          <select value={draft.escrow} onChange={set('escrow')}>
            {ESCROW_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          From
          <input type="date" value={draft.from} onChange={set('from')} />
        </label>
        <label>
          To
          <input type="date" value={draft.to} onChange={set('to')} />
        </label>
        <label className={styles.checkbox}>
          <input type="checkbox" checked={draft.flagged === '1'} onChange={set('flagged')} />
          Needs attention only
        </label>
        <div className={styles.filterButtons}>
          <button type="submit" className="btn btn-primary">
            Apply
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setDraft(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])));
              apply({});
            }}
          >
            Clear
          </button>
        </div>
      </form>

      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.orders?.length === 0 && <p className={styles.empty}>No orders match these filters.</p>}
      {state.orders?.length > 0 && (
        <>
          <p className={styles.muted} role="status">
            {state.total} order{state.total === 1 ? '' : 's'}
            {pages > 1 && ` · page ${page} of ${pages}`}
          </p>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Date</th>
                  <th scope="col">Buyer</th>
                  <th scope="col">Shop</th>
                  <th scope="col">Total</th>
                  <th scope="col">Escrow</th>
                  <th scope="col">
                    <span className="visually-hidden">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.orders.map((o) => (
                  <OrderRow key={o.id} order={o} open={open === o.id} onToggle={() => setOpen(open === o.id ? null : o.id)} />
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className={styles.filterButtons}>
              <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => apply({ ...filters, page: String(page - 1) })}>
                Previous
              </button>
              <button type="button" className="btn btn-secondary" disabled={page >= pages} onClick={() => apply({ ...filters, page: String(page + 1) })}>
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function OrderRow({ order: o, open, onToggle }) {
  return (
    <>
      <tr>
        <td>
          {o.orderNumber} <StatusBadge status={o.status} />
          {flagsOf(o).length > 0 && <span className={styles.muted}> · needs attention</span>}
        </td>
        <td>{formatDate(o.createdAt)}</td>
        <td>
          {personText(o.buyer, 'Unknown buyer').name}
          <br />
          <span className={styles.muted}>{personText(o.buyer).email}</span>
        </td>
        <td>{o.shop?.name ?? 'Unknown shop'}</td>
        <td>
          {totalText(o)}
          {!isPaid(o) && <span className={styles.muted}> · {NO_PAYMENT}</span>}
          {o.charge?.testRate && <span className={styles.muted}> (TEST RATE)</span>}
        </td>
        <td>{escrowText(o)}</td>
        <td>
          <button type="button" className="btn btn-secondary" aria-expanded={open} onClick={onToggle}>
            {open ? 'Hide' : 'Details'}
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7}>
            <OrderDetail id={o.id} />
          </td>
        </tr>
      )}
    </>
  );
}

const ACCOUNT_LABELS = {
  buyer_payments: 'Buyer payments (Flutterwave balance)',
  escrow: 'Escrow',
  seller_payable: 'Owed to seller',
  platform_revenue: 'TICSTO commission',
  processor_fees: 'Flutterwave fees',
};

function OrderDetail({ id }) {
  const [state, setState] = useState({ loading: true });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    api(`/admin/orders/${id}`)
      .then((d) => setState(d))
      .catch((err) => setState({ error: errorText(err) }));
  }, [id, version]);
  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;
  const order = state.order ?? {};
  const ledger = Array.isArray(state.ledger) ? state.ledger : [];
  const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  const payment = order.payment ?? {};
  const c = order.charge;
  return (
    <div className={styles.orderDetail}>
      <dl className={styles.details}>
        {c ? (
          <>
            <dt>Charged</dt>
            <dd>
              {formatMoney(c.totalMinor, c.currency)} at {c.fxRate} {c.currency} per US$1{c.testRate && ' (TEST RATE)'}
            </dd>
            <dt>Commission</dt>
            <dd>{formatMoney(c.commissionMinor, c.currency)}</dd>
            <dt>Seller receives</dt>
            <dd>{formatMoney(c.sellerNetMinor, c.currency)}</dd>
            <dt>Flutterwave fee</dt>
            <dd>{formatMoney(payment.processorFeeMinor, c.currency)} (paid by TICSTO)</dd>
          </>
        ) : (
          <>
            <dt>Total</dt>
            <dd>{formatUsd(order.totalCents)}</dd>
            <dt>Payment</dt>
            <dd>{isPaid(order) ? 'Paid (no ₦ amounts recorded)' : `${NO_PAYMENT}. No ₦ amounts recorded for this order.`}</dd>
          </>
        )}
        {c && !isPaid(order) && (
          <>
            <dt>Payment</dt>
            <dd>{NO_PAYMENT}</dd>
          </>
        )}
        {payment.flwTransactionId && (
          <>
            <dt>Flutterwave transaction</dt>
            <dd>{payment.flwTransactionId}</dd>
          </>
        )}
        {order.escrow?.newSellerHoldDays > 0 && (
          <>
            <dt>New seller hold</dt>
            <dd>
              {plural(order.escrow.newSellerHoldDays, 'extra day')} before the automatic release
              {order.escrow.autoReleaseAt && order.escrow.status === 'held' ? ` (releases ${new Date(order.escrow.autoReleaseAt).toLocaleDateString()})` : ''}
            </dd>
          </>
        )}
        {order.trackingNote && (
          <>
            <dt>Tracking note</dt>
            <dd>{order.trackingNote}</dd>
          </>
        )}
      </dl>
      <h3>History</h3>
      {history.length === 0 ? (
        <p className={styles.muted}>No history recorded.</p>
      ) : (
        <ul>
          {history.map((h, i) => (
            <li key={i}>
              {formatDateTime(h.at) || 'Unknown time'}: <StatusBadge status={h.status} /> {h.note}
            </li>
          ))}
        </ul>
      )}
      <OrderRefunds order={order} refunds={state.refunds} disputes={state.disputes} onChanged={() => setVersion((v) => v + 1)} />
      <h3>Ledger</h3>
      {ledger.length === 0 ? (
        <p className={styles.muted}>No money has moved for this order.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Movement</th>
              <th scope="col">Account</th>
              <th scope="col">Debit</th>
              <th scope="col">Credit</th>
            </tr>
          </thead>
          <tbody>
            {ledger.map((e) => (
              <tr key={e.id}>
                <td>{e.description}</td>
                <td>{ACCOUNT_LABELS[e.account] ?? e.account}</td>
                <td>{e.direction === 'debit' ? formatMoney(e.amountMinor, e.currency) : ''}</td>
                <td>{e.direction === 'credit' ? formatMoney(e.amountMinor, e.currency) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
