import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../../context/AuthContext.jsx';
import Container from './Container.jsx';
import styles from './AreaLayout.module.css';

// Two-column layout for the buyer, seller and admin areas: side nav + page.
export default function AreaLayout({ title, links }) {
  const { user } = useAuth();
  const visible = links.filter((link) => !link.roles || link.roles.includes(user?.role));
  return (
    <Container className={styles.area}>
      <nav className={styles.sidebar} aria-label={title}>
        <p className={styles.title}>{title}</p>
        <ul className={styles.links}>
          {visible.map((link) => (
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
