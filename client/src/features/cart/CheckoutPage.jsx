import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import Container from '../../components/layout/Container.jsx';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useCart } from '../../context/CartContext.jsx';
import { COUNTRIES } from '../../utils/countries.js';
import { useForm } from '../auth/useForm.js';
import { ShopGroup, Totals, useQuote } from './CartPage.jsx';
import styles from './Cart.module.css';

export default function CheckoutPage() {
  const { user } = useAuth();
  const cart = useCart();
  const navigate = useNavigate();
  const saved = user.addresses?.[0];
  const { bind, values, submit, submitting, formError } = useForm({
    fullName: saved?.fullName ?? user.name,
    phone: saved?.phone ?? user.phone ?? '',
    line1: saved?.line1 ?? '',
    line2: saved?.line2 ?? '',
    city: saved?.city ?? '',
    region: saved?.region ?? '',
    postalCode: saved?.postalCode ?? '',
    country: saved?.country ?? user.country ?? '',
  });
  const [saveAddress, setSaveAddress] = useState(true);
  const [{ quote, loading, error }, setQuoteState] = useQuote(cart.items, values.country);

  if (cart.items.length === 0) {
    return (
      <Container>
        <div className={styles.page}>
          <title>Checkout · TICSTO</title>
          <h1>Checkout</h1>
          <p>
            Your cart is empty. <Link to="/products">Start shopping</Link>
          </p>
        </div>
      </Container>
    );
  }

  async function placeOrder(e) {
    e.preventDefault();
    const result = await submit(async (address) => {
      try {
        return await api('/checkout', { method: 'POST', body: { items: cart.items, address, saveAddress, expectedTotalCents: quote.totalCents } });
      } catch (err) {
        // The server sends the up-to-date cart when prices or stock changed.
        if (err.status === 409) {
          const fresh = await api('/cart/quote', { method: 'POST', body: { items: cart.items, country: address.country } }).catch(() => null);
          if (fresh) setQuoteState({ quote: fresh.quote });
        }
        throw err;
      }
    });
    if (result) {
      cart.clear();
      navigate(`/checkout/${result.checkout.checkoutId}`, { replace: true });
    }
  }

  return (
    <Container>
      <title>Checkout · TICSTO</title>
      <div className={styles.page}>
        <h1>Checkout</h1>
        <form onSubmit={placeOrder} noValidate className={styles.layout}>
          <div>
            {formError && <Alert variant="error" title={formError} />}
            <fieldset className={styles.group}>
              <legend className={styles.shopName}>Delivery address</legend>
              <Field label="Recipient’s full name" autoComplete="name" required {...bind('fullName')} />
              <Field label="Phone" type="tel" autoComplete="tel" hint="The courier may call this number." required {...bind('phone')} />
              <Field label="Street address" autoComplete="address-line1" required {...bind('line1')} />
              <Field label="Address line 2 (optional)" autoComplete="address-line2" {...bind('line2')} />
              <Field label="City" autoComplete="address-level2" required {...bind('city')} />
              <Field label="State or region" autoComplete="address-level1" required {...bind('region')} />
              <Field label="Postal code (optional)" autoComplete="postal-code" {...bind('postalCode')} />
              <Field label="Country" as="select" autoComplete="country" required {...bind('country')}>
                <option value="">Choose a country</option>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </Field>
              <label className={styles.checkbox}>
                <input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} /> Save this address for next time
              </label>
            </fieldset>
            {error && <Alert variant="error" title={error} />}
            {quote?.shops.map((g) => (
              <ShopGroup key={g.shop.slug} group={g} />
            ))}
            {quote?.unavailable.length > 0 && (
              <Alert variant="warning" title="Some items are no longer available.">
                <p>
                  <Link to="/cart">Go back to your cart</Link> to remove them.
                </p>
              </Alert>
            )}
          </div>
          <aside className={styles.summary} aria-label="Order summary">
            {quote && <Totals quote={quote} />}
            {loading && <p role="status">Updating…</p>}
            <button type="submit" className={`btn btn-primary ${styles.full}`} disabled={submitting || loading || !quote?.canCheckout}>
              {submitting ? 'Placing order…' : 'Place order'}
            </button>
            {quote && !quote.canCheckout && (
              <p className={styles.problem}>
                <span aria-hidden="true">⚠ </span>Fix the items marked on the left to continue.
              </p>
            )}
            <p className={styles.muted}>Your items are held for you for 15 minutes while you pay.</p>
          </aside>
        </form>
      </div>
    </Container>
  );
}
