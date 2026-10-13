import Container from './layout/Container.jsx';
import styles from './PageShell.module.css';

// Placeholder page used while a roadmap step is still to be built.
export default function PageShell({ title, description, step, contained = true }) {
  const content = (
    <div className={contained ? styles.shell : undefined}>
      <title>{`${title} · TICSTO`}</title>
      <h1>{title}</h1>
      {description && <p className={styles.description}>{description}</p>}
      {step && <p className={styles.step}>Coming in roadmap step {step}.</p>}
    </div>
  );
  return contained ? <Container>{content}</Container> : content;
}
