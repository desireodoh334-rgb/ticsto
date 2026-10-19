import Markdown, { stripComments } from '../../components/Markdown.jsx';
import Container from '../../components/layout/Container.jsx';
import styles from './InfoPage.module.css';

// A simple text page (About, Contact, FAQ, Returns, Terms, Privacy). The text
// comes from client/src/content/pages/*.md, written by the client.
export default function InfoPage({ title, source }) {
  const hasText = stripComments(source).length > 0;
  return (
    <Container>
      <article className={styles.page}>
        <title>{`${title} · TICSTO`}</title>
        <h1>{title}</h1>
        {hasText ? (
          <div className={styles.prose}>
            <Markdown source={source} />
          </div>
        ) : (
          <p className={styles.empty}>We’re preparing this page. Please check back soon.</p>
        )}
      </article>
    </Container>
  );
}
