import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { LINK_MESSAGES, tokenFromSearch } from './verifyEmailToken.js';

// Opened from the email verification link: /verify-email?token=<id>.<secret>
export default function VerifyEmailPage() {
  const { search } = useLocation();
  const token = tokenFromSearch(search);
  const { user, refresh } = useAuth();
  const [state, setState] = useState(() => (token ? { busy: true } : { code: 'link_invalid' }));
  const sent = useRef(false); // the link works once: never send it twice

  useEffect(() => {
    if (!token || sent.current) return;
    sent.current = true;
    api('/auth/verify-email', { method: 'POST', body: { token } })
      .then((res) => {
        setState({ email: res.email });
        refresh?.(); // the seller page then shows the application form
      })
      .catch((err) => setState(err.code && LINK_MESSAGES[err.code] ? { code: err.code } : { error: errorText(err) }));
  }, [token, refresh]);

  const failure = state.code && LINK_MESSAGES[state.code];
  const alreadyConfirmed = state.code === 'link_used' && user?.emailVerified;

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
      {alreadyConfirmed && (
        <Alert variant="success" title="Your email address is already confirmed.">
          <p>
            This link has been used. <Link to="/seller">Continue to your seller application</Link>.
          </p>
        </Alert>
      )}
      {failure && !alreadyConfirmed && (
        <Alert variant="error" title={failure.title}>
          <p>
            {failure.body}{' '}
            {state.code === 'link_used' ? (
              user ? <Link to="/seller">Go to the seller page</Link> : <Link to="/login?next=/seller">Sign in to check</Link>
            ) : (
              <Link to={user ? '/seller' : '/login?next=/seller'}>{user ? 'Send a new link from the seller page' : 'Sign in to send a new link'}</Link>
            )}
            .
          </p>
        </Alert>
      )}
      {state.error && <Alert variant="error" title={state.error} />}
    </>
  );
}
