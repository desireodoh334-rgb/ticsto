import { formatDateTime } from '../../utils/money.js';
import styles from './Admin.module.css';

export const ACTION_LABELS = {
  shop_approved: 'Shop approved',
  shop_rejected: 'Changes requested',
  shop_suspended: 'Shop suspended',
  shop_reinstated: 'Shop reinstated',
  user_banned: 'Account banned',
  user_unbanned: 'Account unbanned',
  product_approved: 'Product approved',
  product_rejected: 'Product sent back',
  referral_cancelled: 'Referral cancelled',
  payout_run_approved: 'Payout run approved',
  payout_run_rejected: 'Payout run rejected',
  payout_retried: 'Payout retried',
  payout_settled: 'Payout settled',
  payout_account_approved: 'Payout account approved',
  payout_account_unchecked_approval: 'Approved without name check',
  new_seller_hold_waived: 'New-seller hold waived',
  dispute_decided: 'Dispute decided',
  refund_sent: 'Refund sent',
  refund_recorded: 'Refund recorded',
  review_hidden: 'Review hidden',
  review_shown: 'Review shown again',
  report_dismissed: 'Report dismissed',
  report_actioned: 'Report acted on',
};

// Admin decisions, newest first.
export default function ActionLog({ actions, showTarget = false }) {
  const list = Array.isArray(actions) ? actions : [];
  if (!list.length) return <p className={styles.empty}>No admin actions yet.</p>;
  return (
    <ul className={styles.plainList}>
      {list.map((a) => (
        <li key={a.id} className={styles.card}>
          <p>
            <strong>{ACTION_LABELS[a.action] ?? a.action}</strong>
            {showTarget && <span className={styles.muted}> · {a.targetType}</span>} · {formatDateTime(a.at)} · {a.admin?.name ?? 'Unknown admin'}
          </p>
          {a.reason && <p className={styles.preLine}>{a.reason}</p>}
        </li>
      ))}
    </ul>
  );
}
