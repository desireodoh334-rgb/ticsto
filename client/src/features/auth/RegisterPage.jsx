import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Field from '../../components/form/Field.jsx';
import PasswordField from '../../components/form/PasswordField.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { safeNextPath } from '../../routes/RequireAuth.jsx';
import { COUNTRIES } from '../../utils/countries.js';
import { emailInputProps, normalizeEmail } from '../../utils/email.js';
import { useForm } from './useForm.js';
import styles from './AuthForm.module.css';

export default function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const { bind, submit, submitting, formError } = useForm({
    name: '',
    email: '',
    password: '',
    country: '',
    phone: '',
  });

  if (user) return <Navigate to={next} replace />;

  async function onSubmit(e) {
    e.preventDefault();
    const created = await submit((fields) => register({ ...fields, email: normalizeEmail(fields.email) }));
    if (created) navigate(next, { replace: true });
  }

  return (
    <div className={styles.page}>
      <title>Create your account · TICSTO</title>
      <h1>Create your TICSTO account</h1>
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        {formError && (
          <div className={styles.alert}>
            <Alert variant="error" title={formError} />
          </div>
        )}
        <Field label="Full name" autoComplete="name" required {...bind('name')} />
        <Field label="Email" {...emailInputProps('email')} required {...bind('email')} />
        <PasswordField
          label="Password"
          autoComplete="new-password"
          hint="At least 8 characters. A short phrase is easy to remember."
          required
          minLength={8}
          maxLength={128}
          {...bind('password')}
        />
        <Field label="Country" as="select" autoComplete="country" required {...bind('country')}>
          <option value="">Choose your country</option>
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </Field>
        <Field label="Phone (optional)" type="tel" autoComplete="tel" hint="Include your country code, e.g. +234." {...bind('phone')} />
        <button type="submit" className={`btn btn-primary ${styles.submit}`} disabled={submitting}>
          {submitting ? 'Creating your account…' : 'Create account'}
        </button>
      </form>
      <p className={styles.switch}>
        Already have an account? <Link to={`/login${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`}>Sign in</Link>
      </p>
    </div>
  );
}
