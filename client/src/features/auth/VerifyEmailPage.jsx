import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

// Opened from the email verification link: /verify-email?token=...
export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { user, refresh } = useAuth();
  const [state, setState] = useState({ busy: true });
  const sent = useRef(false); // the link works once: never send it twice

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    api('/auth/verify-email', { method: 'POST', body: { token } })
      .then((res) => {
        setState({ email: res.email });
        refresh?.();
      })
      .catch((err) => setState({ error: errorText(err) }));
  }, [token, refresh]);

  return (
    <>
      <title>Confirm your email · TICSTO</title>
      <h1>Confirm your email</h1>
      {state.busy && <p role="status">Checking your link…</p>}
      {state.email && (
        <Alert variant="success" title="Your email address is confirmed.">
          <p>
            Thank you. {user ? <Link to="/seller">Continue to your seller application</Link> : <Link to="/login?next=/seller">Sign in to continue</Link>}.
          </p>
        </Alert>
      )}
      {state.error && (
        <Alert variant="error" title={state.error}>
          <p>
            <Link to="/seller">Go to the seller page</Link> to send a new link.
          </p>
        </Alert>
      )}
    </>
  );
}
