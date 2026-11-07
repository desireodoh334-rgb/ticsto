import { useState } from 'react';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import styles from './Seller.module.css';

// Shown instead of the seller application until the email is confirmed.
export default function VerifyEmailNotice({ email }) {
  const [state, setState] = useState({});
  async function send() {
    setState({ busy: true });
    try {
      const res = await api('/auth/verify-email/send', { method: 'POST' });
      setState({ sentTo: res.email ?? email, verified: res.alreadyVerified });
    } catch (err) {
      setState({ error: errorText(err) });
    }
  }
  if (state.verified) {
    return (
      <Alert variant="success" title="Your email is already confirmed.">
        <p>Reload this page to continue.</p>
      </Alert>
    );
  }
  return (
    <section className={styles.statusCard} aria-labelledby="verify-email">
      <h2 id="verify-email">First, confirm your email address</h2>
      <p>Before you apply, we need to know that {email} is yours. We’ll send you a link; open it to confirm.</p>
      {state.error && <Alert variant="error" title={state.error} />}
      {state.sentTo && (
        <Alert variant="success" title={`We sent a link to ${state.sentTo}.`}>
          <p>It works once and expires in 24 hours. Can’t find it? Check your spam folder, or send it again.</p>
        </Alert>
      )}
      <p className={styles.actions}>
        <button type="button" className="btn btn-primary" disabled={state.busy} onClick={send}>
          {state.sentTo ? 'Send the link again' : 'Send me a link'}
        </button>
      </p>
    </section>
  );
}
