import { useState } from 'react';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { COUNTRIES } from '../../utils/countries.js';
import { useForm } from '../auth/useForm.js';
import styles from './Account.module.css';

export default function ProfilePage() {
  const { user, updateProfile } = useAuth();
  const [saved, setSaved] = useState(false);
  const { bind, submit, submitting, formError } = useForm({
    name: user.name,
    country: user.country,
    phone: user.phone,
  });

  async function onSubmit(e) {
    e.preventDefault();
    setSaved(false);
    if (await submit(updateProfile)) setSaved(true);
  }

  return (
    <div className={styles.narrow}>
      <title>Profile · TICSTO</title>
      <h1>Profile</h1>
      <form onSubmit={onSubmit} noValidate>
        {formError && <Alert variant="error" title={formError} />}
        {saved && <Alert variant="success" title="Your details were saved." />}
        <div className={styles.fields}>
          <Field label="Email" value={user.email} disabled hint="Your email can’t be changed yet." />
          <Field label="Full name" autoComplete="name" required {...bind('name')} />
          <Field label="Country" as="select" autoComplete="country" required {...bind('country')}>
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </Field>
          <Field label="Phone (optional)" type="tel" autoComplete="tel" {...bind('phone')} />
        </div>
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? 'Saving…' : 'Save changes'}
        </button>
      </form>
    </div>
  );
}
