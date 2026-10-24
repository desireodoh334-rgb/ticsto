import { useRef, useState } from 'react';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import { imageUrl } from '../../utils/images.js';
import styles from './Seller.module.css';

const MAX_IMAGES = 8;

// Upload, reorder and remove a product's photos. The first photo is the main one.
export default function ProductImages({ product, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const input = useRef(null);
  const images = product.images;
  const base = `/seller/products/${product.id}`;

  async function run(action) {
    setBusy(true);
    setError(null);
    try {
      const data = await action();
      onChange(data.product);
    } catch (err) {
      // 503 = image storage not configured yet: a warning, not the seller's fault.
      setError({ variant: err.status === 503 ? 'warning' : 'error', message: err.fields?.images ?? errorText(err) });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  function upload(e) {
    const files = [...e.target.files];
    if (!files.length) return;
    const body = new FormData();
    for (const f of files) body.append('images', f);
    run(() => api(`${base}/images`, { method: 'POST', body }));
  }

  function move(index, delta) {
    const order = images.map((img) => img.id);
    [order[index], order[index + delta]] = [order[index + delta], order[index]];
    run(() => api(`${base}/images/order`, { method: 'PUT', body: { order } }));
  }

  const remove = (img) => run(() => api(`${base}/images/${encodeURIComponent(img.id)}`, { method: 'DELETE' }));

  return (
    <section className={styles.fieldset} aria-labelledby="photos-heading">
      <h2 id="photos-heading" className={styles.sectionTitle}>
        Photos
      </h2>
      <p className={styles.note}>Up to {MAX_IMAGES} photos, JPEG, PNG or WebP, 5 MB each. The first photo is the one buyers see first.</p>
      {error && <Alert variant={error.variant} title={error.message} />}
      {images.length > 0 && (
        <ol className={styles.photoGrid}>
          {images.map((img, i) => (
            <li key={img.id}>
              <img src={imageUrl(img.url, { width: 240, height: 240, crop: 'fill' })} alt={`Photo ${i + 1}${i === 0 ? ' (main)' : ''}`} />
              {i === 0 && <span className={styles.mainTag}>Main photo</span>}
              <div className={styles.photoActions}>
                <button type="button" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`Move photo ${i + 1} earlier`}>
                  ←
                </button>
                <button type="button" disabled={busy || i === images.length - 1} onClick={() => move(i, 1)} aria-label={`Move photo ${i + 1} later`}>
                  →
                </button>
                <button type="button" disabled={busy} onClick={() => remove(img)}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {images.length < MAX_IMAGES && (
        <p>
          <label htmlFor="photo-upload" className={styles.uploadLabel}>
            {busy ? 'Working…' : 'Add photos'}
          </label>
          <input id="photo-upload" ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={upload} className={styles.fileInput} />
        </p>
      )}
    </section>
  );
}
