import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import Icon from '../Icon.jsx';
import styles from './SearchBar.module.css';

// Header search: goes to the shop with ?q=. On the shop page it shows the
// current search so it can be edited.
export default function SearchBar({ onDark = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const current = location.pathname === '/products' ? new URLSearchParams(location.search).get('q') ?? '' : '';
  const [q, setQ] = useState(current);

  useEffect(() => setQ(current), [current]);

  function onSubmit(e) {
    e.preventDefault();
    const term = q.trim();
    navigate(term ? `/products?q=${encodeURIComponent(term)}` : '/products');
  }

  return (
    <form role="search" className={`${styles.search} ${onDark ? styles.onDark : ''}`} onSubmit={onSubmit}>
      <label htmlFor="header-search" className="visually-hidden">
        Search products on TICSTO
      </label>
      <input id="header-search" type="search" name="q" placeholder="Search products" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
      <button type="submit" aria-label="Search">
        <Icon name="search" size={20} strokeWidth={2.25} />
      </button>
    </form>
  );
}
