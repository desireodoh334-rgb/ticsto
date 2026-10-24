import { useEffect, useState } from 'react';
import Alert from '../../components/Alert.jsx';
import { apiBlob, errorText } from '../../api/client.js';
import styles from './Admin.module.css';

const LABELS = { government_id: 'Government ID', business_registration: 'Business registration' };

// Loads a private document through the admin API (with the admin's session)
// and shows it from memory. There is no public link to the file.
export default function DocumentViewer({ shopId, doc }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let objectUrl;
    let cancelled = false;
    apiBlob(`/admin/shops/${shopId}/documents/${doc.id}`)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((err) => !cancelled && setError(errorText(err)));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [shopId, doc.id]);

  const label = LABELS[doc.kind] ?? doc.kind;
  return (
    <figure className={styles.document}>
      <figcaption>
        <strong>{label}</strong> <span className={styles.muted}>({Math.ceil(doc.size / 1024)} KB)</span>
      </figcaption>
      {error && <Alert variant="error" title={error} />}
      {!url && !error && <p role="status">Loading…</p>}
      {url && doc.mimeType.startsWith('image/') && <img src={url} alt={`${label} submitted by the seller`} />}
      {url && doc.mimeType === 'application/pdf' && (
        <a href={url} target="_blank" rel="noreferrer" className="btn btn-secondary">
          Open PDF
        </a>
      )}
    </figure>
  );
}
