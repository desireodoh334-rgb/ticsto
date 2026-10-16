import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { safeNextPath } from '../../routes/RequireAuth.jsx';
import { useForm } from './useForm.js';
import styles from './AuthForm.module.css';

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const { bind, submit, submitting, formError } = useForm({ email: '', password: '' });

  if (user) return <Navigate to={next} replace />;

  async function onSubmit(e) {
    e.preventDefault();
    const signedIn = await submit(({ email, password }) => login(email, password));
    if (signedIn) navigate(next, { replace: true });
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
        <Field label="Email" type="email" autoComplete="email" required {...bind('email')} />
        <Field label="Password" type="password" autoComplete="current-password" required {...bind('password')} />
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
