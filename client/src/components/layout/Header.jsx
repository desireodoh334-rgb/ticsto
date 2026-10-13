import Container from './Container.jsx';
import Logo from './Logo.jsx';
import styles from './Header.module.css';

// Section links on the home page until real routes exist.
const NAV_LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#sell', label: 'Sell on TICSTO' },
];

export default function Header() {
  return (
    <header className={styles.header}>
      <Container className={styles.inner}>
        <Logo />
        <nav aria-label="Main">
          <ul className={styles.nav}>
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href} className={styles.link}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </Container>
    </header>
  );
}
