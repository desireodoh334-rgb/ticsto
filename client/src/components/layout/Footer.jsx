import { Link } from 'react-router';
import { INFO_PAGES } from '../../features/info/pages.js';
import Container from './Container.jsx';
import styles from './Footer.module.css';

const page = (path) => {
  const p = INFO_PAGES.find((x) => x.path === path);
  return { to: `/${p.path}`, label: p.label };
};

const COLUMNS = [
  {
    title: 'Shop',
    links: [
      { to: '/products', label: 'All products' },
      { to: '/cart', label: 'Your cart' },
      { to: '/account/orders', label: 'My orders' },
    ],
  },
  {
    title: 'Sell',
    links: [
      { to: '/seller', label: 'Sell on TICSTO' },
      { to: '/seller/products', label: 'Seller dashboard' },
    ],
  },
  {
    title: 'Account',
    links: [
      { to: '/login', label: 'Sign in' },
      { to: '/register', label: 'Create an account' },
      { to: '/account/profile', label: 'Profile' },
    ],
  },
  {
    title: 'TICSTO',
    // The blog is server-rendered, so it's a full page load, not an app route.
    links: [page('about'), page('contact'), page('faq'), { to: '/blog', label: 'Blog', page: true }],
  },
  {
    title: 'Policies',
    links: [page('returns'), page('terms'), page('privacy')],
  },
];

export default function Footer() {
  const year = new Date().getFullYear();
  return (
    <footer className={styles.footer}>
      <Container>
        <div className={styles.top}>
          <div className={styles.about}>
            <Link to="/" className={styles.brand} aria-label="TICSTO home">
              TICSTO
            </Link>
            <p className={styles.tagline}>Where African sellers and buyers do business. Verified shops, one checkout, and payments held until your order ships.</p>
          </div>
          <nav className={styles.columns} aria-label="Footer">
            {COLUMNS.map((col) => (
              <div key={col.title}>
                <h2 className={styles.colTitle}>{col.title}</h2>
                <ul className={styles.links}>
                  {col.links.map((l) => (
                    <li key={l.to}>
                      {l.page ? <a href={l.to}>{l.label}</a> : <Link to={l.to}>{l.label}</Link>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className={styles.bottom}>
          <p>© {year} TICSTO. All rights reserved.</p>
          <p>Prices in US dollars.</p>
        </div>
      </Container>
    </footer>
  );
}
