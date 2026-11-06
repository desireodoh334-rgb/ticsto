import { PackageOpen } from 'lucide-react';
import styles from './Dashboard.module.css';

export const STATUSES = [
  { key: 'paid', label: 'Paid', color: 'var(--color-accent-blue)' },
  { key: 'shipped', label: 'Shipped', color: 'var(--color-accent-violet)' },
  { key: 'delivered', label: 'Delivered', color: 'var(--color-accent-teal)' },
  { key: 'completed', label: 'Completed', color: 'var(--color-success)' },
  { key: 'disputed', label: 'Problem reported', color: 'var(--color-accent-amber)' },
  { key: 'cancelledRefunded', label: 'Cancelled or refunded', color: 'var(--color-accent-grey)' },
];

const R = 54;
const C = 2 * Math.PI * R;

// Orders by status: an SVG donut with the total in the middle and a legend
// that names every status with its count (colour is never the only signal).
export default function StatusDonut({ byStatus, total }) {
  if (!total) {
    return (
      <div className={styles.empty}>
        <PackageOpen aria-hidden="true" />
        <p>
          <strong>No orders in this period.</strong>
          <br />
          New orders will show up here.
        </p>
      </div>
    );
  }
  let offset = 0;
  const segments = STATUSES.map((s) => {
    const count = byStatus[s.key] ?? 0;
    const length = (count / total) * C;
    const seg = { ...s, count, length, offset };
    offset += length;
    return seg;
  });
  const summary = segments.map((s) => `${s.label} ${s.count}`).join(', ');

  return (
    <div className={styles.donutWrap}>
      <figure className={styles.donut} role="img" aria-label={`Orders by status, ${total} in total: ${summary}.`}>
        <svg viewBox="0 0 140 140" aria-hidden="true" focusable="false">
          <circle cx="70" cy="70" r={R} fill="none" stroke="var(--color-chart-grid)" strokeWidth="16" />
          {segments
            .filter((s) => s.count > 0)
            .map((s) => (
              <circle
                key={s.key}
                cx="70"
                cy="70"
                r={R}
                fill="none"
                stroke={s.color}
                strokeWidth="16"
                strokeDasharray={`${Math.max(0, s.length - 2)} ${C}`}
                strokeDashoffset={-s.offset}
                transform="rotate(-90 70 70)"
              />
            ))}
        </svg>
        <figcaption className={styles.donutCentre}>
          <strong className={styles.num}>{total}</strong>
          <span>orders</span>
        </figcaption>
      </figure>
      <ul className={styles.legend}>
        {segments.map((s) => (
          <li key={s.key}>
            <span className={styles.swatch} style={{ background: s.color }} aria-hidden="true" />
            <span className={styles.legendLabel}>{s.label}</span>
            <span className={styles.num}>{s.count}</span>
            <span className={styles.legendPct}>{Math.round((s.count / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
