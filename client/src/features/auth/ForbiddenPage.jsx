import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Container from '../../components/layout/Container.jsx';

export default function ForbiddenPage() {
  return (
    <Container>
      <div style={{ paddingBlock: 'var(--space-12)', maxWidth: '640px' }}>
        <title>No access · TICSTO</title>
        <h1>You don’t have access to this page</h1>
        <Alert variant="warning" title="This area is for a different type of account.">
          <p>If you think this is a mistake, contact TICSTO support.</p>
        </Alert>
        <p style={{ marginTop: 'var(--space-6)' }}>
          <Link to="/account">Go to my account</Link>
        </p>
      </div>
    </Container>
  );
}
