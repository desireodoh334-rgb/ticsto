import { Link } from 'react-router';
import Container from '../../components/layout/Container.jsx';

export default function NotFoundPage() {
  return (
    <Container>
      <div style={{ paddingBlock: 'var(--space-12)' }}>
        <title>Page not found · TICSTO</title>
        <h1>Page not found</h1>
        <p>We couldn’t find that page on TICSTO.</p>
        <Link to="/" className="btn btn-primary">
          Go to the home page
        </Link>
      </div>
    </Container>
  );
}
