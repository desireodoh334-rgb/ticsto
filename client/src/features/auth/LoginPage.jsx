import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import PasswordField from '../../components/form/PasswordField.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { safeNextPath } from '../../routes/RequireAuth.jsx';
import { emailInputProps, normalizeEmail } from '../../utils/email.js';
import { getRememberedEmail, setRememberedEmail } from '../../utils/rememberEmail.js';
import { useForm } from './useForm.js';
import styles from './AuthForm.module.css';

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  // Only the email is ever remembered on this device; never the password.
  const [remembered] = useState(() => getRememberedEmail());
  const [remember, setRemember] = useState(Boolean(remembered));
  const { bind, submit, submitting, formError } = useForm({ email: remembered, password: '' });

  if (user) return <Navigate to={next} replace />;

  async function onSubmit(e) {
    e.preventDefault();
    const signedIn = await submit(({ email, password }) => login(normalizeEmail(email), password));
    if (signedIn) {
      setRememberedEmail(bind('email').value, remember);
      navigate(next, { replace: true });
    }
  }

  return (
    <div className={styles.page}>
      <title>Sign in · TICSTO</title>
      <h1>Sign in to TICSTO</h1>
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        {formError && (
          <div className={styles.alert}>
            <Alert variant="error" title={formError} />
          </div>
        )}
        <Field label="Email" {...emailInputProps('username')} required {...bind('email')} />
        <PasswordField label="Password" autoComplete="current-password" required {...bind('password')} />
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => {
              setRemember(e.target.checked);
              if (!e.target.checked) setRememberedEmail('', false); // forget it right away
            }}
          />
          Remember my email on this device
        </label>
        <button type="submit" className={`btn btn-primary ${styles.submit}`} disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className={styles.switch}>
        New to TICSTO? <Link to={`/register${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`}>Create an account</Link>
      </p>
    </div>
  );
}
