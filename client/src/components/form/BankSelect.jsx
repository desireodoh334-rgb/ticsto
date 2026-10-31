import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client.js';
import Field from './Field.jsx';

// Flutterwave's bank list (OPay, PalmPay and other mobile-money banks
// included), loaded once per page.
let cached = null;
export function useBanks() {
  const [state, setState] = useState(cached ? { banks: cached } : { loading: true });
  useEffect(() => {
    if (cached) return undefined;
    let cancelled = false;
    api('/banks')
      .then((d) => {
        cached = d.banks;
        if (!cancelled) setState({ banks: d.banks });
      })
      .catch(() => !cancelled && setState({ failed: true }));
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}

// A search box and a list of banks. `onChange` receives the bank code.
export default function BankSelect({ banks, value, onChange, error, name = 'bankCode' }) {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = q ? banks.filter((b) => b.name.toLowerCase().includes(q)) : banks;
    // Keep the chosen bank in the list while searching.
    const chosen = banks.find((b) => b.code === value);
    return chosen && !matches.includes(chosen) ? [chosen, ...matches] : matches;
  }, [banks, query, value]);

  return (
    <>
      <Field label="Find your bank" type="search" hint="Type part of the name, e.g. OPay, PalmPay, Access." value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      <Field label="Bank" as="select" name={name} required value={value} onChange={(e) => onChange(e.target.value)} error={error}>
        <option value="">{shown.length ? 'Choose your bank' : 'No bank matches your search'}</option>
        {shown.map((b) => (
          <option key={b.code} value={b.code}>
            {b.name}
          </option>
        ))}
      </Field>
    </>
  );
}
