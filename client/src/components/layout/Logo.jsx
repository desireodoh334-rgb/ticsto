import { Link } from 'react-router';
import styles from './Logo.module.css';

// Red wordmark. On a dark background it becomes a red badge with white text,
// because red text on dark doesn't have enough contrast.
export default function Logo({ onDark = false }) {
  return (
    <Link to="/" className={`${styles.logo} ${onDark ? styles.onDark : ''}`} aria-label="TICSTO home">
      TICSTO
    </Link>
  );
}
