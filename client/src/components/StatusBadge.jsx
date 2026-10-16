import styles from './StatusBadge.module.css';

// Status shown with an icon and a word, never by color alone.
const STATUSES = {
  pending: { label: 'Under review', tone: 'warning', icon: 'M12 7v5l3 2M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z' },
  approved: { label: 'Approved', tone: 'success', icon: 'M4 12.5 9.5 18 20 6' },
  rejected: { label: 'Changes needed', tone: 'error', icon: 'M6 6l12 12M18 6 6 18' },
  suspended: { label: 'Suspended', tone: 'error', icon: 'M5 5l14 14M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z' },
};

export default function StatusBadge({ status }) {
  const s = STATUSES[status] ?? { label: status, tone: 'warning', icon: '' };
  return (
    <span className={`${styles.badge} ${styles[s.tone]}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={s.icon} />
      </svg>
      {s.label}
    </span>
  );
}
