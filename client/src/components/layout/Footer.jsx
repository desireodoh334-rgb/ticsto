import Container from './Container.jsx';
import styles from './Footer.module.css';

export default function Footer() {
  const year = new Date().getFullYear();
  return (
    <footer className={styles.footer}>
      <Container className={styles.inner}>
        <p className={styles.brand}>TICSTO</p>
        <p className={styles.tagline}>A marketplace for Africa.</p>
        <p className={styles.copy}>© {year} TICSTO. All rights reserved.</p>
      </Container>
    </footer>
  );
}
