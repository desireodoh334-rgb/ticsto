import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Container from '../../components/layout/Container.jsx';
import { api, errorText } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useCart } from '../../context/CartContext.jsx';
import { imageUrl } from '../../utils/images.js';
import { formatMoney, formatRate, formatUsd } from '../../utils/money.js';
import { productPath } from '../products/ProductCard.jsx';
import styles from './Cart.module.css';

// Prices the cart on the server whenever it changes.
export function useQuote(items, country) {
  const [state, setState] = useState({ loading: items.length > 0 });
  const key = JSON.stringify(items) + country;
  useEffect(() => {
    if (!items.length) return setState({ quote: null });
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    api('/cart/quote', { method: 'POST', body: { items, country } })
      .then((d) => !cancelled && setState({ quote: d.quote }))
      .catch((err) => !cancelled && setState({ error: errorText(err) }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [state, setState];
}

export function ShopGroup({ group, editable, cart }) {
  return (
    <section className={styles.group} aria-label={`Items from ${group.shop.name}`}>
      <h2 className={styles.shopName}>
        From <Link to={`/shops/${group.shop.slug}`}>{group.shop.name}</Link>
      </h2>
      {group.problems.map((p) => (
        <Alert key={p} variant="warning" title={p} />
      ))}
      <ul className={styles.lines}>
        {group.lines.map((line) => (
          <li key={line.productId} className={styles.line}>
            <div className={styles.thumb}>{line.image && <img src={imageUrl(line.image, { width: 120, height: 120, crop: 'fill' })} alt="" />}</div>
            <div className={styles.lineInfo}>
              <Link to={productPath({ id: line.productId, slug: line.slug })} className={styles.lineTitle}>
                {line.title}
              </Link>
              <span className={styles.muted}>{formatUsd(line.unitPriceUsdCents)} each</span>
              {line.problems.map((p) => (
                <span key={p} className={styles.problem}>
                  <span aria-hidden="true">⚠ </span>
                  {p}
                </span>
              ))}
            </div>
            <div className={styles.qty}>
              {editable ? (
                <>
                  <label htmlFor={`qty-${line.productId}`} className="visually-hidden">
                    Quantity of {line.title}
                  </label>
                  <select id={`qty-${line.productId}`} value={line.qty} onChange={(e) => cart.setQty(line.productId, Number(e.target.value))}>
                    {Array.from({ length: Math.max(line.qty, Math.min(Math.max(line.stock, 1), 99)) }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={styles.remove} onClick={() => cart.remove(line.productId)}>
                    Remove<span className="visually-hidden"> {line.title}</span>
                  </button>
                </>
              ) : (
                <span>Qty {line.qty}</span>
              )}
            </div>
            <span className={styles.lineTotal}>{formatUsd(line.lineTotalCents)}</span>
          </li>
        ))}
      </ul>
      <p className={styles.shipping}>
        Shipping from this shop: <strong>{group.shippingCents === 0 ? 'Free' : formatUsd(group.shippingCents)}</strong>
      </p>
    </section>
  );
}

// Shown whenever the test-mode fallback rate is used instead of Flutterwave's.
export function TestRateNote() {
  return (
    <dd className={styles.rateNote}>
      <Alert variant="warning" title="TEST RATE">
        <p>Flutterwave’s exchange rate wasn’t available, so a fixed test-mode rate is used. This only happens in test mode.</p>
      </Alert>
    </dd>
  );
}

export function Totals({ quote }) {
  return (
    <dl className={styles.totals}>
      <dt>Items</dt>
      <dd>{formatUsd(quote.itemsCents)}</dd>
      <dt>Shipping</dt>
      <dd>{formatUsd(quote.shippingCents)}</dd>
      <dt className={styles.grand}>Total</dt>
      <dd className={styles.grand}>{formatUsd(quote.totalCents)}</dd>
      {quote.charge && (
        <>
          <dt>You pay about</dt>
          <dd>{formatMoney(quote.charge.totalMinor, quote.charge.currency)}</dd>
          <dd className={`${styles.muted} ${styles.rateNote}`}>
            At today’s rate, {formatRate(quote.charge.fxRate, quote.charge.currency)}. The rate is fixed when you place the order.
          </dd>
          {quote.charge.testRate && <TestRateNote />}
        </>
      )}
    </dl>
  );
}

export default function CartPage() {
  const cart = useCart();
  const { user } = useAuth();
  const [{ quote, loading, error }] = useQuote(cart.items, user?.country);

  return (
    <Container>
      <title>Your cart · TICSTO</title>
      <div className={styles.page}>
        <h1>Your cart</h1>
        {cart.items.length === 0 && (
          <p>
            Your cart is empty. <Link to="/products">Start shopping</Link>
          </p>
        )}
        {error && <Alert variant="error" title={error} />}
        {loading && !quote && <p role="status">Loading…</p>}
        {quote && cart.items.length > 0 && (
          <div className={styles.layout}>
            <div>
              {quote.unavailable.length > 0 && (
                <Alert variant="warning" title={`${quote.unavailable.length} item${quote.unavailable.length > 1 ? 's are' : ' is'} no longer available.`}>
                  <button type="button" className={styles.linkButton} onClick={() => quote.unavailable.forEach((u) => cart.remove(u.productId))}>
                    Remove {quote.unavailable.length > 1 ? 'them' : 'it'} from your cart
                  </button>
                </Alert>
              )}
              {quote.shops.map((g) => (
                <ShopGroup key={g.shop.slug} group={g} editable cart={cart} />
              ))}
            </div>
            <aside className={styles.summary} aria-label="Order summary">
              <Totals quote={quote} />
              {quote.shops.length > 1 && <p className={styles.muted}>Each shop sends its items as a separate order. You pay once for all of them.</p>}
              {quote.canCheckout ? (
                <Link to={user ? '/checkout' : '/login?next=%2Fcheckout'} className={`btn btn-primary ${styles.full}`}>
                  {user ? 'Check out' : 'Sign in to check out'}
                </Link>
              ) : (
                <p className={styles.problem}>
                  <span aria-hidden="true">⚠ </span>Fix the items marked above to check out.
                </p>
              )}
              <p className={styles.muted}>Prices are in US dollars.</p>
            </aside>
          </div>
        )}
      </div>
    </Container>
  );
}
