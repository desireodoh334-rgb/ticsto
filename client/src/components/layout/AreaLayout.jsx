import { NavLink, Outlet } from 'react-router';
import Container from './Container.jsx';
import styles from './AreaLayout.module.css';

// Two-column layout for the buyer, seller and admin areas: side nav + page.
export default function AreaLayout({ title, links }) {
  return (
    <Container className={styles.area}>
      <nav className={styles.sidebar} aria-label={title}>
        <p className={styles.title}>{title}</p>
        <ul className={styles.links}>
          {links.map((link) => (
            <li key={link.to}>
              <NavLink to={link.to} end={link.end} className={styles.link}>
                {link.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className={styles.content}>
        <Outlet />
      </div>
    </Container>
  );
}
