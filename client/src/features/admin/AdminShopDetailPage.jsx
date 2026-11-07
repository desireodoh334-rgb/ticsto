import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api, errorText } from '../../api/client.js';
import { countryName } from '../../utils/countries.js';
import ActionLog from './ActionLog.jsx';
import DocumentViewer from './DocumentViewer.jsx';
import ReasonAction from './ReasonAction.jsx';
import styles from './Admin.module.css';
import { formatMoney } from '../../utils/money.js';

const PAYOUT_METHODS = { bank: 'Bank account', mobile_money: 'Mobile money' };

export default function AdminShopDetailPage() {
  const { id } = useParams();
  const [state, setState] = useState({ loading: true });
  const [reason, setReason] = useState('');
  const [action, setAction] = useState({});

  const load = useCallback(() => {
    api(`/admin/shops/${id}`)
      .then((data) => setState({ shop: data.shop }))
      .catch((err) => setState({ error: errorText(err) }));
  }, [id]);
  useEffect(load, [load]);

  async function review(kind) {
    setAction({ busy: kind });
    try {
      await api(`/admin/shops/${id}/${kind}`, { method: 'POST', body: kind === 'reject' ? { reason } : {} });
      setAction({ done: kind === 'approve' ? 'Shop approved. The owner is now a seller.' : 'Changes requested. The seller will see your reason.' });
      setReason('');
      load();
    } catch (err) {
      setAction({ error: errorText(err), fields: err.fields });
    }
  }

  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;

  const { shop } = state;
  const v = shop.verification;
  const a = v?.address;

  return (
    <>
      <title>{`${shop.name} · Shop approvals · TICSTO`}</title>
      <p>
        <Link to="/admin/shops">← Back to shop approvals</Link>
      </p>
      <h1 className={styles.heading}>
        {shop.name} <StatusBadge status={shop.status} />
      </h1>

      {action.done && <Alert variant="success" title={action.done} />}

      <div className={styles.columns}>
        <section aria-labelledby="details">
          <h2 id="details">Details</h2>
          <dl className={styles.details}>
            <dt>Owner account</dt>
            <dd>
              {shop.owner?.name} ({shop.owner?.email})
            </dd>
            <dt>Email verified</dt>
            <dd>{shop.checks?.emailVerified ? 'Yes' : 'No: the shop can’t be approved until the seller confirms their email'}</dd>
            <dt>Full name (as on ID)</dt>
            <dd>{v?.legalName}</dd>
            <dt>Phone</dt>
            <dd>{v?.phone}</dd>
            <dt>Phone verified</dt>
            <dd>
              {shop.checks?.phoneVerified ? 'Yes' : 'No'}
              {!shop.checks?.phoneVerified && (shop.checks?.phoneVerificationRequired ? ': needed before approval' : ' (phone checks are off, so this doesn’t block approval)')}
            </dd>
            <dt>Address</dt>
            <dd>
              {[a?.line1, a?.line2, a?.city, a?.region, a?.postalCode, countryName(a?.country)].filter(Boolean).join(', ')}
            </dd>
            <dt>Description</dt>
            <dd>{shop.description || '—'}</dd>
            <dt>Payout account</dt>
            <dd>
              {PAYOUT_METHODS[shop.payout?.method]}, {shop.payout?.provider}
              <br />
              {shop.payout?.accountName}, ending {shop.payout?.accountLast4} ({shop.payout?.currency})
            </dd>
            <dt>Submitted</dt>
            <dd>{shop.submittedAt ? new Date(shop.submittedAt).toLocaleString() : ''}</dd>
            {shop.reviewedAt && (
              <>
                <dt>Reviewed</dt>
                <dd>
                  {new Date(shop.reviewedAt).toLocaleString()} by {shop.reviewedBy}
                </dd>
              </>
            )}
            {shop.rejectionReason && (
              <>
                <dt>Reason given</dt>
                <dd>{shop.rejectionReason}</dd>
              </>
            )}
          </dl>
        </section>

        <section aria-labelledby="documents">
          <h2 id="documents">Documents</h2>
          <p className={styles.muted}>Private. Only admins can see these. Don’t download or share them.</p>
          {v?.documents.map((doc) => (
            <DocumentViewer key={doc.id} shopId={shop.id} doc={doc} />
          ))}
        </section>
      </div>

      {(shop.status === 'approved' || shop.status === 'suspended') && (
        <section className={styles.review} aria-labelledby="suspension">
          <h2 id="suspension">{shop.status === 'suspended' ? 'Suspended' : 'Suspend shop'}</h2>
          {shop.status === 'suspended' ? (
            <>
              <p>
                Suspended {shop.suspendedAt ? new Date(shop.suspendedAt).toLocaleString() : ''}
                {shop.suspendReason ? `: ${shop.suspendReason}` : ''}
              </p>
              <ReasonAction path={`/admin/shops/${shop.id}/reinstate`} label="Reinstate shop" hint="Its products show again and it can take orders. Payouts resume." onDone={() => load()} />
            </>
          ) : (
            <ReasonAction
              path={`/admin/shops/${shop.id}/suspend`}
              label="Suspend shop"
              busyLabel="Suspending…"
              hint="Its products disappear and it can’t take new orders. Money owed stays owed, payouts stop. The seller can still ship orders already paid."
              onDone={() => load()}
            />
          )}
        </section>
      )}

      {shop.status === 'approved' && (
        <section className={styles.review} aria-labelledby="new-seller-hold">
          <h2 id="new-seller-hold">New-seller hold</h2>
          {shop.newSellerHold?.waived ? (
            <p>
              Waived {new Date(shop.newSellerHold.at).toLocaleString()}: {shop.newSellerHold.reason}
            </p>
          ) : (
            <>
              <p className={styles.muted}>Until this shop has completed a few orders, orders it ships wait a few extra days before the payment is released automatically.</p>
              <ReasonAction
                path={`/admin/shops/${shop.id}/new-seller-hold/waive`}
                label="Waive the hold for this shop"
                busyLabel="Waiving…"
                hint="Orders it ships from now on, and those shipped but not yet delivered, use the normal escrow days."
                onDone={() => load()}
              />
            </>
          )}
        </section>
      )}

      <ReferralSection shop={shop} onChanged={load} />

      <section aria-labelledby="admin-actions">
        <h2 id="admin-actions">Admin actions</h2>
        <ActionLog actions={shop.actions} />
      </section>

      {shop.status === 'pending' && (
        <section className={styles.review} aria-labelledby="decision">
          <h2 id="decision">Decision</h2>
          {action.error && <Alert variant="error" title={action.error} />}
          <p>Check the name on the ID matches the full name and the payout account name.</p>
          <button type="button" className="btn btn-primary" disabled={!!action.busy} onClick={() => review('approve')}>
            {action.busy === 'approve' ? 'Approving…' : 'Approve shop'}
          </button>
          <div className={styles.reject}>
            <Field
              label="Reason for requesting changes"
              as="textarea"
              rows={3}
              hint="The seller sees this. Say what to fix, e.g. “The ID photo is blurry.”"
              value={reason}
              error={action.fields?.reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <button type="button" className="btn btn-secondary" disabled={!!action.busy} onClick={() => review('reject')}>
              {action.busy === 'reject' ? 'Sending…' : 'Request changes'}
            </button>
          </div>
        </section>
      )}
    </>
  );
}

// Who referred this shop (referral program), with a way to cancel it, and
// this shop's own code.
function ReferralSection({ shop, onChanged }) {
  const [reason, setReason] = useState('');
  const [state, setState] = useState({});
  const r = shop.referral;
  if (!r && !shop.referralCode) return null;

  async function cancel() {
    setState({ busy: true });
    try {
      await api(`/admin/shops/${shop.id}/referral/cancel`, { method: 'POST', body: { reason } });
      setState({ done: true });
      setReason('');
      onChanged();
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }

  return (
    <section aria-labelledby="referral">
      <h2 id="referral">Referral</h2>
      {state.done && <Alert variant="success" title="Referral cancelled. The referrer earns nothing from this shop." />}
      <dl className={styles.details}>
        {shop.referralCode && (
          <>
            <dt>This shop’s code</dt>
            <dd>
              {shop.referralCode} ({shop.referredShopCount ?? 0} shop{shop.referredShopCount === 1 ? '' : 's'} referred)
            </dd>
            {shop.referralTotals && (
              <>
                <dt>Referral credits</dt>
                <dd>
                  Earned {formatMoney(shop.referralTotals.earnedMinor, shop.referralTotals.currency)}, paid {formatMoney(shop.referralTotals.paidMinor, shop.referralTotals.currency)}, reversed{' '}
                  {formatMoney(shop.referralTotals.reversedMinor, shop.referralTotals.currency)}
                </dd>
              </>
            )}
          </>
        )}
        {r && (
          <>
            <dt>Referred by</dt>
            <dd>
              {r.referrer ? <Link to={`/admin/shops/${r.referrer.id}`}>{r.referrer.name}</Link> : 'Unknown shop'} with code {r.code}
            </dd>
            <dt>Referral status</dt>
            <dd>{r.status === 'cancelled' ? `Cancelled${r.cancelReason ? `: ${r.cancelReason}` : ''}` : 'Active'}</dd>
          </>
        )}
      </dl>
      {r?.status === 'active' && (
        <div className={styles.reject}>
          {state.error && !state.fields && <Alert variant="error" title={state.error} />}
          <Field
            label="Reason for cancelling the referral"
            as="textarea"
            rows={2}
            hint="For example, the two shops belong to the same person."
            value={reason}
            error={state.fields?.reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <button type="button" className="btn btn-secondary" disabled={state.busy} onClick={cancel}>
            {state.busy ? 'Cancelling…' : 'Cancel referral'}
          </button>
        </div>
      )}
    </section>
  );
}
