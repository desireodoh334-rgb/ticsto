import { useEffect, useState } from 'react';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import styles from './Admin.module.css';

const percent = (rate) => `${+(rate * 100).toFixed(2)}%`;

function CategoryRow({ category, defaultRate, onSaved }) {
  const [value, setValue] = useState(category.commissionRate == null ? '' : String(+(category.commissionRate * 100).toFixed(2)));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(changes) {
    setBusy(true);
    setError('');
    try {
      const d = await api(`/admin/categories/${category.id}`, { method: 'PATCH', body: changes });
      onSaved(d.category);
    } catch (err) {
      setError(err.fields?.commissionRate ?? errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function saveCommission(e) {
    e.preventDefault();
    const text = value.trim();
    if (text === '') return save({ commissionRate: null });
    const n = Number(text);
    if (!Number.isFinite(n) || n < 0 || n > 100) return setError('Enter a number from 0 to 100, or leave it empty for the default.');
    save({ commissionRate: Math.round(n * 100) / 10000 });
  }

  const inputId = `commission-${category.id}`;
  return (
    <tr>
      <th scope="row">{category.name}</th>
      <td>
        <form onSubmit={saveCommission} className={styles.inlineForm}>
          <label htmlFor={inputId} className="visually-hidden">
            Commission for {category.name}, percent
          </label>
          <input id={inputId} inputMode="decimal" value={value} placeholder={percent(defaultRate).replace('%', '')} onChange={(e) => setValue(e.target.value)} aria-describedby={error ? `${inputId}-err` : undefined} aria-invalid={error ? true : undefined} />
          <span>%</span>
          <button type="submit" className="btn btn-secondary" disabled={busy}>
            Save
          </button>
        </form>
        <span className={styles.muted}>{category.commissionRate == null ? `Default (${percent(defaultRate)})` : `Override: ${percent(category.commissionRate)}`}</span>
        {error && (
          <p id={`${inputId}-err`} className={styles.inlineError}>
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
        )}
      </td>
      <td>
        <label className={styles.checkbox}>
          <input type="checkbox" checked={category.isActive} disabled={busy} onChange={(e) => save({ isActive: e.target.checked })} />
          {category.isActive ? 'Shown' : 'Hidden'}
        </label>
      </td>
    </tr>
  );
}

export default function AdminCategoriesPage() {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    api('/admin/categories')
      .then((d) => setState(d))
      .catch((err) => setState({ error: errorText(err) }));
  }, []);

  const replace = (updated) => setState((s) => ({ ...s, categories: s.categories.map((c) => (c.id === updated.id ? updated : c)) }));

  return (
    <>
      <title>Categories · TICSTO</title>
      <h1>Categories</h1>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.categories?.length === 0 && (
        <Alert variant="warning" title="No categories yet.">
          <p>
            Run <code>npm run seed:categories</code> in the server folder.
          </p>
        </Alert>
      )}
      {state.categories?.length > 0 && (
        <>
          <p className={styles.muted}>Leave the commission empty to use the default ({percent(state.defaultCommissionRate)}). Hidden categories can’t be chosen for new products.</p>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">Commission</th>
                  <th scope="col">Visible</th>
                </tr>
              </thead>
              <tbody>
                {state.categories.map((c) => (
                  <CategoryRow key={c.id} category={c} defaultRate={state.defaultCommissionRate} onSaved={replace} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
