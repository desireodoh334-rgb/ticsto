import { NavLink, useNavigate } from 'react-router';
import { useAuth } from '../../context/AuthContext.jsx';
import Container from './Container.jsx';
import Logo from './Logo.jsx';
import styles from './Header.module.css';

function navLinks(user) {
  const links = [
    { to: '/products', label: 'Shop' },
    { to: '/seller', label: user?.role === 'seller' ? 'Seller' : 'Sell on TICSTO' },
  ];
  if (user?.role === 'admin') links.push({ to: '/admin', label: 'Admin' });
  links.push({ to: '/cart', label: 'Cart' });
  links.push(user ? { to: '/account', label: 'My account' } : { to: '/login', label: 'Sign in' });
  return links;
}

export default function Header() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();

  async function onSignOut() {
    await logout();
    navigate('/');
  }

  return (
    <header className={styles.header}>
      <Container className={styles.inner}>
        <Logo />
        <nav aria-label="Main">
          <ul className={styles.nav}>
            {navLinks(loading ? null : user).map((link) => (
              <li key={link.to}>
                <NavLink to={link.to} className={styles.link}>
                  {link.label}
                </NavLink>
              </li>
            ))}
            {user && (
              <li>
                <button type="button" className={styles.signOut} onClick={onSignOut}>
                  Sign out
                </button>
              </li>
            )}
          </ul>
        </nav>
      </Container>
    </header>
  );
}
