import { useState } from 'react';
import { ApiError, errorText } from '../../api/client.js';

// Form state plus API error handling: the API's message goes at the top of
// the form and its per-field messages next to each field.
export function useForm(initial) {
  const [values, setValues] = useState(initial);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const bind = (name) => ({
    name,
    value: values[name],
    error: fieldErrors[name],
    onChange: (e) => {
      setValues((v) => ({ ...v, [name]: e.target.value }));
      setFieldErrors(({ [name]: _cleared, ...rest }) => rest);
    },
  });

  async function submit(action) {
    setSubmitting(true);
    setFormError('');
    setFieldErrors({});
    try {
      return await action(values);
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fields);
      setFormError(errorText(err));
      return undefined;
    } finally {
      setSubmitting(false);
    }
  }

  return { values, bind, submit, submitting, formError };
}
