import { NavLink } from 'react-router';
import Container from './Container.jsx';
import Logo from './Logo.jsx';
import styles from './Header.module.css';

const NAV_LINKS = [
  { to: '/products', label: 'Shop' },
  { to: '/seller', label: 'Sell on TICSTO' },
  { to: '/cart', label: 'Cart' },
  { to: '/login', label: 'Sign in' },
];

export default function Header() {
  return (
    <header className={styles.header}>
      <Container className={styles.inner}>
        <Logo />
        <nav aria-label="Main">
          <ul className={styles.nav}>
            {NAV_LINKS.map((link) => (
              <li key={link.to}>
                <NavLink to={link.to} className={styles.link}>
                  {link.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </Container>
    </header>
  );
}
