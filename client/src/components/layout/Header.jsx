import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../../context/AuthContext.jsx';
import { useCart } from '../../context/CartContext.jsx';
import Container from './Container.jsx';
import Logo from './Logo.jsx';
import SearchBar from './SearchBar.jsx';
import styles from './Header.module.css';

function navLinks(user, cartCount) {
  const links = [
    { to: '/products', label: 'Shop' },
    { to: '/seller', label: user?.role === 'seller' ? 'Seller' : 'Sell on TICSTO' },
  ];
  if (user?.role === 'admin') links.push({ to: '/admin', label: 'Admin' });
  links.push({ to: '/cart', label: cartCount ? `Cart (${cartCount})` : 'Cart', ariaLabel: cartCount ? `Cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}` : undefined });
  links.push(user ? { to: '/account', label: 'My account' } : { to: '/login', label: 'Sign in' });
  return links;
}

// On the home page the header sits over the hero photo until you scroll; it
// then turns solid white like on every other page.
function useOverPhoto() {
  const { pathname } = useLocation();
  const isHome = pathname === '/';
  const [atTop, setAtTop] = useState(true);
  useEffect(() => {
    if (!isHome) return undefined;
    const onScroll = () => setAtTop(window.scrollY < 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [isHome]);
  return isHome && atTop;
}

export default function Header({ headerRef }) {
  const { user, loading, logout } = useAuth();
  const { count } = useCart();
  const navigate = useNavigate();
  const overPhoto = useOverPhoto();

  async function onSignOut() {
    await logout();
    navigate('/');
  }

  return (
    <header ref={headerRef} className={`${styles.header} ${overPhoto ? styles.overPhoto : ''}`}>
      <Container className={styles.inner}>
        <div className={styles.logo}>
          <Logo onDark={overPhoto} />
        </div>
        <div className={styles.search}>
          <SearchBar onDark={overPhoto} />
        </div>
        <nav aria-label="Main" className={styles.navWrap}>
          <ul className={styles.nav}>
            {navLinks(loading ? null : user, count).map((link) => (
              <li key={link.to}>
                <NavLink to={link.to} className={styles.link} aria-label={link.ariaLabel}>
                  {link.label}
                </NavLink>
              </li>
            ))}
            {user && (
              <li>
                <button type="button" className={styles.link} onClick={onSignOut}>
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
