import { useEffect, useState } from 'react';
import Alert from '../../components/Alert.jsx';
import BankSelect, { useBanks } from '../../components/form/BankSelect.jsx';
import Field from '../../components/form/Field.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate, formatMoney } from '../../utils/money.js';
import { plural } from '../../utils/plural.js';
import { useForm } from '../auth/useForm.js';
import styles from './Seller.module.css';

const PAYOUT_LABELS = {
  awaiting_approval: 'In the next payout run',
  processing: 'Sent, waiting for the bank',
  paid: 'Paid',
  failed: 'Not completed',
  unknown: 'Being checked',
};

// Never show the name on the ID or at the bank: only that they don't match.
export const NAME_MISMATCH_TEXT = 'The account name doesn’t match your verified ID. Use an account in your own name.';
export const NAME_UNCHECKED_TEXT = 'We couldn’t confirm the account name yet. We’ll review it.';

function reviewText(account) {
  if (account.review === 'verified') return REVIEW_TEXT.verified;
  if (account.nameCheck === 'mismatch' || account.nameMatches === false) return NAME_MISMATCH_TEXT;
  if (account.nameCheck === 'unchecked') return NAME_UNCHECKED_TEXT;
  return REVIEW_TEXT[account.review] ?? '';
}

const REVIEW_TEXT = {
  unverified: 'We check the account name with your bank before your first payout.',
  verified: 'Checked. Payouts go to this account.',
  name_mismatch: 'The account name doesn’t match your verified ID. Use an account in your own name.',
  changed: 'You changed your payout account. Payouts are on hold until TICSTO approves the change.',
};

function AccountForm({ account, onSaved, onCancel }) {
  const banks = useBanks();
  const { bind, values, submit, submitting, formError } = useForm({ bankCode: account?.bankCode ?? '', accountNumber: '', accountName: account?.accountName ?? '' });
  async function onSubmit(e) {
    e.preventDefault();
    const d = await submit((vals) => api('/seller/payout-account', { method: 'PUT', body: vals }));
    if (d) onSaved(d.account);
  }
  return (
    <form onSubmit={onSubmit} noValidate className={styles.form}>
      {formError && <Alert variant="error" title={formError} />}
      {banks.loading && <p role="status">Loading banks…</p>}
      {banks.failed && <Alert variant="warning" title="We couldn’t load the list of banks. Please try again in a few minutes." />}
      {banks.banks && <BankSelect banks={banks.banks} value={values.bankCode} error={bind('bankCode').error} onChange={(code) => bind('bankCode').onChange({ target: { value: code } })} />}
      <Field label="Account number" inputMode="numeric" autoComplete="off" hint="10 digits. For OPay or PalmPay, usually your phone number without the first 0." required {...bind('accountNumber')} />
      <Field label="Account name" hint="The name the account is registered under." required {...bind('accountName')} />
      <p className={styles.note}>
        Changing to a different account number or bank puts payouts on hold until TICSTO approves the change. Choosing your bank for the account you already gave us doesn’t.
      </p>
      <div className={styles.actionsRow}>
        <button type="submit" className="btn btn-primary" disabled={submitting || !banks.banks}>
          {submitting ? 'Saving…' : 'Save payout account'}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export default function SellerPayoutsPage() {
  const [state, setState] = useState({ loading: true });
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = () =>
    api('/seller/payouts')
      .then((d) => setState(d))
      .catch((err) => setState({ error: errorText(err) }));
  useEffect(() => {
    load();
  }, []);

  if (state.loading) return <p role="status">Loading…</p>;
  if (state.error) return <Alert variant="error" title={state.error} />;

  const { account, totals, payouts, minimumMinor } = state;
  const t = totals[0] ?? { currency: 'NGN', owedMinor: 0, inTransitMinor: 0, paidMinor: 0 };

  return (
    <>
      <title>Payouts · TICSTO</title>
      <h1>Payouts</h1>

      {account?.needsBank && !editing && (
        <Alert variant="warning" title="Choose your bank from the list to get paid.">
          <p>Your bank was typed in when you applied. Pick it from the list once, so we can send your payouts.</p>
          <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}>
            Choose my bank
          </button>
        </Alert>
      )}
      {saved && <Alert variant="success" title="Payout account saved." />}

      <dl className={styles.totals}>
        <div>
          <dt>Owed to you</dt>
          <dd>{formatMoney(t.owedMinor, t.currency)}</dd>
        </div>
        <div>
          <dt>On the way</dt>
          <dd>{formatMoney(t.inTransitMinor, t.currency)}</dd>
        </div>
        <div>
          <dt>Paid to you</dt>
          <dd>{formatMoney(t.paidMinor, t.currency)}</dd>
        </div>
      </dl>
      {t.owedMinor < 0 && (
        <Alert variant="warning" title={`You owe TICSTO ${formatMoney(-t.owedMinor, t.currency)}.`}>
          <p>A refund was made on an order you had already been paid for. It will be taken from your next payouts.</p>
        </Alert>
      )}
      <p className={styles.note}>
        Payment for an order is owed to you once it’s released (after delivery). TICSTO sends what you’re owed in a daily payout, once it reaches {formatMoney(minimumMinor, t.currency)}; smaller amounts are added to the next
        one. TICSTO pays the transfer fee.
      </p>

      <section className={styles.statusCard} aria-labelledby="payout-account">
        <h2 id="payout-account">Payout account</h2>
        {account && !editing && (
          <>
            <dl className={styles.details}>
              <dt>Bank</dt>
              <dd>{account.needsBank ? `${account.bankName} (not chosen from the list yet)` : account.bankName}</dd>
              <dt>Account</dt>
              <dd>
                {account.accountName}, ending {account.accountLast4}
              </dd>
            </dl>
            <p className={styles.note}>{reviewText(account)}</p>
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(true)}>
              Change payout account
            </button>
          </>
        )}
        {editing && (
          <AccountForm
            account={account}
            onCancel={() => setEditing(false)}
            onSaved={(acc) => {
              setEditing(false);
              setSaved(true);
              setState((s) => ({ ...s, account: acc }));
            }}
          />
        )}
      </section>

      <h2 className={styles.sectionTitle}>Your payouts</h2>
      {payouts.length === 0 ? (
        <p className={styles.note}>No payouts yet.</p>
      ) : (
        <ul className={styles.orderList}>
          {payouts.map((p) => (
            <li key={p.id} className={styles.orderCard}>
              <div className={styles.titleRow}>
                <strong>{formatMoney(p.amountMinor, p.currency)}</strong>
                <StatusBadge status={p.status === 'paid' ? 'completed' : p.status === 'failed' ? 'disputed' : 'pending'} label={PAYOUT_LABELS[p.status] ?? p.status} />
              </div>
              {p.referralMinor > 0 && (
                <p className={styles.note}>
                  Sales {formatMoney(p.earningsMinor, p.currency)} + referral credits {formatMoney(p.referralMinor, p.currency)}
                </p>
              )}
              <p className={styles.note}>
                {plural(p.orderCount, 'order')} · to {p.bankName} ending {p.accountLast4} · {p.paidAt ? `paid ${formatDate(p.paidAt)}` : `created ${formatDate(p.createdAt)}`}
              </p>
              {p.status === 'failed' && <p className={styles.note}>The bank didn’t accept this payout. The money is still owed to you; TICSTO will try again or contact you.</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
