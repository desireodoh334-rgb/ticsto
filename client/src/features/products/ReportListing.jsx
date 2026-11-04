import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import styles from './Products.module.css';

const REASONS = [
  ['counterfeit', 'Fake or counterfeit'],
  ['prohibited_item', 'Not allowed on TICSTO'],
  ['misleading', 'Misleading description or photos'],
  ['offensive', 'Offensive'],
  ['scam', 'Looks like a scam'],
  ['other', 'Something else'],
];

// "Report this listing" (decision 9.6). TICSTO reviews every report; the
// listing is never hidden automatically.
export default function ReportListing({ productId }) {
  const { user } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [state, setState] = useState({});

  if (!user) {
    return (
      <p className={styles.reportLine}>
        <Link to={`/login?next=${encodeURIComponent(location.pathname)}`}>Sign in to report this listing</Link>
      </p>
    );
  }
  if (state.done) return <Alert variant="success" title="Thanks, we’ll review it." />;

  async function submit(e) {
    e.preventDefault();
    setState({ busy: true });
    try {
      await api(`/products/${productId}/report`, { method: 'POST', body: { reason, details } });
      setState({ done: true });
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }

  return open ? (
    <form onSubmit={submit} noValidate className={styles.reportForm}>
      <h2 className={styles.subheading}>Report this listing</h2>
      {state.error && !state.fields && <Alert variant="error" title={state.error} />}
      <Field label="What’s wrong?" as="select" value={reason} error={state.fields?.reason} onChange={(e) => setReason(e.target.value)}>
        <option value="">Choose one</option>
        {REASONS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Field>
      <Field label="Details (optional)" as="textarea" rows={3} maxLength={2000} value={details} error={state.fields?.details} onChange={(e) => setDetails(e.target.value)} />
      <button type="submit" className="btn btn-primary" disabled={state.busy || !reason}>
        Send report
      </button>{' '}
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  ) : (
    <p className={styles.reportLine}>
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>
        Report this listing
      </button>
    </p>
  );
}
