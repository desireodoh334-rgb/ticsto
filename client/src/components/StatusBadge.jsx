import styles from './StatusBadge.module.css';

// Status shown with an icon and a word, never by color alone.
const STATUSES = {
  pending: { label: 'Under review', tone: 'warning', icon: 'M12 7v5l3 2M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z' },
  approved: { label: 'Approved', tone: 'success', icon: 'M4 12.5 9.5 18 20 6' },
  rejected: { label: 'Changes needed', tone: 'error', icon: 'M6 6l12 12M18 6 6 18' },
  suspended: { label: 'Suspended', tone: 'error', icon: 'M5 5l14 14M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z' },
  draft: { label: 'Draft', tone: 'neutral', icon: 'M4 20h4L19 9l-4-4L4 16v4Z' },
  archived: { label: 'Archived', tone: 'neutral', icon: 'M3 7h18v4H3zM5 11v9h14v-9M10 15h4' },
  // Orders
  pending_payment: { label: 'Awaiting payment', tone: 'warning', icon: 'M12 7v5l3 2M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z' },
  cancelled: { label: 'Cancelled', tone: 'neutral', icon: 'M6 6l12 12M18 6 6 18' },
  paid: { label: 'Paid', tone: 'success', icon: 'M4 12.5 9.5 18 20 6' },
  shipped: { label: 'Shipped', tone: 'neutral', icon: 'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z' },
  delivered: { label: 'Delivered', tone: 'success', icon: 'M4 12.5 9.5 18 20 6' },
  completed: { label: 'Completed', tone: 'success', icon: 'M4 12.5 9.5 18 20 6' },
  disputed: { label: 'Problem reported', tone: 'warning', icon: 'M12 2 1 21h22L12 2Zm0 6 .01 6M12 17.5v.01' },
  refunded: { label: 'Refunded', tone: 'neutral', icon: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3' },
  partially_refunded: { label: 'Partly refunded', tone: 'neutral', icon: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3' },
};

// `label` replaces the default wording, e.g. "Live" for an approved product.
export default function StatusBadge({ status, label }) {
  const s = { ...(STATUSES[status] ?? { label: status || 'Unknown', tone: 'warning', icon: '' }), ...(label && { label }) };
  return (
    <span className={`${styles.badge} ${styles[s.tone]}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={s.icon} />
      </svg>
      {s.label}
    </span>
  );
}
