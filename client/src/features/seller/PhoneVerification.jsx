import { useState } from 'react';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import styles from './Seller.module.css';

// PHONE_VERIFICATION=on: the seller enters the 6-digit SMS code before their
// shop can be approved.
export default function PhoneVerification({ phone, onVerified }) {
  const [code, setCode] = useState('');
  const [state, setState] = useState({});
  async function send() {
    setState({ busy: true });
    try {
      await api('/shops/mine/phone/send-code', { method: 'POST' });
      setState({ sent: true });
    } catch (err) {
      setState({ error: errorText(err) });
    }
  }
  async function verify(e) {
    e.preventDefault();
    setState((s) => ({ ...s, busy: true, error: null, fields: null }));
    try {
      await api('/shops/mine/phone/verify', { method: 'POST', body: { code } });
      onVerified();
    } catch (err) {
      setState((s) => ({ ...s, busy: false, error: err.fields ? null : errorText(err), fields: err.fields }));
    }
  }
  return (
    <div className={styles.statusCard}>
      <h3>Verify your phone number</h3>
      <p>We’ll text a 6-digit code to {phone}. Your shop can be approved once you’ve entered it.</p>
      {state.error && <Alert variant="error" title={state.error} />}
      {!state.sent ? (
        <button type="button" className="btn btn-primary" disabled={state.busy} onClick={send}>
          Text me a code
        </button>
      ) : (
        <form onSubmit={verify} noValidate>
          <Field label="6-digit code" hint="It expires in 10 minutes." inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} error={state.fields?.code} />
          <p className={styles.actionsRow}>
            <button type="submit" className="btn btn-primary" disabled={state.busy}>
              Verify
            </button>
            <button type="button" className="btn btn-secondary" disabled={state.busy} onClick={send}>
              Send a new code
            </button>
          </p>
        </form>
      )}
    </div>
  );
}
