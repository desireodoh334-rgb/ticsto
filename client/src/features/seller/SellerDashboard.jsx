import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api, errorText } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import ApplicationForm from './ApplicationForm.jsx';
import ShippingForm from './ShippingForm.jsx';
import PhoneVerification from './PhoneVerification.jsx';
import VerifyEmailNotice from './VerifyEmailNotice.jsx';
import styles from './Seller.module.css';
import { formatMoney } from '../../utils/money.js';

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
}

export default function SellerDashboard() {
  const { user, refresh } = useAuth();
  const [state, setState] = useState({ loading: true });
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    Promise.all([api('/shops/mine'), api('/shops/meta')])
      .then(([mine, meta]) => setState({ shop: mine.shop, meta }))
      .catch((err) => setState({ error: errorText(err) }));
  }, []);

  // An approval changes the user's role on the server; pick it up here.
  const shopStatus = state.shop?.status;
  useEffect(() => {
    if (shopStatus === 'approved' && user.role !== 'seller') refresh();
  }, [shopStatus, user.role, refresh]);

  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;

  const { shop, meta } = state;
  const title = <title>Seller dashboard · TICSTO</title>;

  if (user.role === 'admin') {
    return (
      <>
        {title}
        <h1>Seller dashboard</h1>
        <Alert variant="warning" title="Admin accounts can’t open a shop.">
          <p>Use a separate account if you want to sell on TICSTO.</p>
        </Alert>
      </>
    );
  }

  // Applying needs a confirmed email address.
  if ((!shop || editing) && !user.emailVerified) {
    return (
      <>
        {title}
        <h1>{shop ? 'Update your application' : 'Sell on TICSTO'}</h1>
        <VerifyEmailNotice email={user.email} />
      </>
    );
  }

  if (!shop || editing) {
    return (
      <>
        {title}
        <h1>{shop ? 'Update your application' : 'Sell on TICSTO'}</h1>
        {!shop && (
          <p className={styles.note}>
            Tell us about you and your business. The TICSTO team reviews every application before a shop goes live.
          </p>
        )}
        <ApplicationForm
          meta={meta}
          shop={shop}
          onSubmitted={(updated) => {
            setState({ shop: updated, meta });
            setEditing(false);
            window.scrollTo(0, 0);
          }}
        />
      </>
    );
  }

  return (
    <>
      {title}
      <h1>Seller dashboard</h1>
      <section className={styles.statusCard} aria-labelledby="shop-status">
        <h2 id="shop-status">
          {shop.name} <StatusBadge status={shop.status} />
        </h2>

        {shop.status === 'pending' && (
          <p>Thanks! We received your application on {formatDate(shop.submittedAt)}. We’ll review it and update this page.</p>
        )}
        {shop.status === 'pending' && shop.phoneVerificationRequired && !shop.application.phoneVerified && (
          <PhoneVerification
            phone={shop.application.phone}
            onVerified={() => setState((s) => ({ ...s, shop: { ...s.shop, application: { ...s.shop.application, phoneVerified: true } } }))}
          />
        )}

        {shop.status === 'rejected' && (
          <>
            <Alert variant="error" title="Your application needs changes.">
              <p>{shop.rejectionReason}</p>
            </Alert>
            <p className={styles.actions}>
              <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}>
                Update and resubmit
              </button>
            </p>
          </>
        )}

        {shop.status === 'approved' && (
          <>
            <ShippingForm shop={shop} onSaved={(updated) => setState((s) => ({ ...s, shop: updated }))} />
            <p>Your shop is live. Add products and send them for review; they appear on TICSTO once approved.</p>
            {shop.referralCode && <ReferralCode code={shop.referralCode} />}
            <p className={styles.actionsRow}>
              <Link to="/seller/products/new" className="btn btn-primary">
                Add a product
              </Link>
              <Link to={`/shops/${shop.slug}`} className="btn btn-secondary">
                View your shop page
              </Link>
            </p>
          </>
        )}

        {shop.status === 'suspended' && (
          <Alert variant="error" title="Your shop is suspended.">
            <p>Your products are hidden and you can’t take new orders. Please contact TICSTO support.</p>
            <p>
              You can still <Link to="/seller/orders">ship orders that were already paid</Link>. Money you’re owed stays owed, and payouts resume if the shop is reinstated (
              <Link to="/seller/payouts">see payouts</Link>).
            </p>
          </Alert>
        )}

        <dl className={styles.details}>
          <dt>Payout account</dt>
          <dd>
            {shop.payout.provider}, ending {shop.payout.accountLast4} ({shop.payout.currency})
            {shop.status === 'approved' && shop.payout.needsBank && (
              <>
                <br />
                <Link to="/seller/payouts">Choose your bank from the list</Link> so we can pay you.
              </>
            )}
          </dd>
          {shop.referredWithCode && (
            <>
              <dt>Referral code used</dt>
              <dd>{shop.referredWithCode}</dd>
            </>
          )}
          <dt>Documents sent</dt>
          <dd>{shop.application.documents.map((d) => (d.kind === 'government_id' ? 'Government ID' : 'Business registration')).join(', ')}</dd>
        </dl>
      </section>
    </>
  );
}

// Referral earnings: totals only (decision R.3).
function ReferralTotals() {
  const [t, setT] = useState(null);
  useEffect(() => {
    api('/seller/referrals')
      .then((d) => setT(d.totals))
      .catch(() => setT(null));
  }, []);
  return (
    <>
      <p className={styles.note}>
        You earn 2% of the item sales of each seller you refer, for 12 months from the day their shop is approved. Credits are held for 30 days, then paid with your payouts.
      </p>
      {t && (
        <dl className={styles.details}>
          <dt>Shops referred</dt>
          <dd>{t.shopsReferred}</dd>
          <dt>Earned</dt>
          <dd>{formatMoney(t.earnedMinor, t.currency)}</dd>
          <dt>On hold (30 days)</dt>
          <dd>{formatMoney(t.onHoldMinor, t.currency)}</dd>
          <dt>Ready for your next payout</dt>
          <dd>{formatMoney(t.readyMinor, t.currency)}</dd>
          <dt>Paid</dt>
          <dd>{formatMoney(t.paidMinor, t.currency)}</dd>
          {t.reversedMinor > 0 && (
            <>
              <dt>Reversed (refunds)</dt>
              <dd>{formatMoney(t.reversedMinor, t.currency)}</dd>
            </>
          )}
        </dl>
      )}
    </>
  );
}

// The seller's own code to share with other sellers (referral program).
function ReferralCode({ code }) {
  const link = `${window.location.origin}/seller?ref=${encodeURIComponent(code)}`;
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className={styles.referral}>
      <h3 className={styles.sectionTitle}>Your referral code</h3>
      <p>
        <strong className={styles.code}>{code}</strong>
      </p>
      <p className={styles.note}>
        Share it with other sellers. They enter it when they apply, or open your link: <span className={styles.link}>{link}</span>
      </p>
      <ReferralTotals />
      <button type="button" className="btn btn-secondary" onClick={copy}>
        Copy link
      </button>
      <span role="status" className={styles.note}>
        {copied ? ' Link copied.' : ''}
      </span>
    </div>
  );
}
