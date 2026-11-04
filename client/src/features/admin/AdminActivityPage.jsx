import { useEffect, useState } from 'react';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import ActionLog from './ActionLog.jsx';
import styles from './Admin.module.css';

// Every admin decision, newest first (the last 200).
export default function AdminActivityPage() {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    api('/admin/actions')
      .then((d) => setState({ actions: d.actions }))
      .catch((err) => setState({ error: errorText(err) }));
  }, []);
  return (
    <>
      <title>Admin activity · TICSTO</title>
      <h1>Admin activity</h1>
      <p className={styles.muted}>Every admin decision with its reason. Entries can’t be edited or deleted.</p>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.actions && <ActionLog actions={state.actions} showTarget />}
    </>
  );
}
