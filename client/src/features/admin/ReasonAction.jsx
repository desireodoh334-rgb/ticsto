import { useState } from 'react';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import styles from './Admin.module.css';

// An admin decision that needs a typed reason (decision 9.1): a reason box and
// a button that posts { reason } (plus `body`) to `path`.
export default function ReasonAction({ path, label, busyLabel = 'Saving…', hint, body = {}, onDone, primary = false }) {
  const [reason, setReason] = useState('');
  const [state, setState] = useState({});
  async function submit() {
    setState({ busy: true });
    try {
      const d = await api(path, { method: 'POST', body: { ...body, reason } });
      setReason('');
      setState({});
      onDone?.(d);
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }
  return (
    <div className={styles.reject}>
      {state.error && !state.fields?.reason && <Alert variant="error" title={state.error} />}
      <Field label="Reason (required)" as="textarea" rows={2} hint={hint} value={reason} error={state.fields?.reason} onChange={(e) => setReason(e.target.value)} />
      <button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-secondary'}`} disabled={state.busy} onClick={submit}>
        {state.busy ? busyLabel : label}
      </button>
    </div>
  );
}
