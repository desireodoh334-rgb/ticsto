import styles from './Reviews.module.css';

// "★★★★☆" with the rating in words for screen readers.
export function Stars({ rating }) {
  const r = Math.round(Number(rating) || 0);
  return (
    <span className={styles.stars} role="img" aria-label={`Rated ${Number(rating || 0).toFixed(1).replace(/\.0$/, '')} out of 5`}>
      {'★'.repeat(r)}
      {'☆'.repeat(5 - r)}
    </span>
  );
}

// 1-5 stars as radio buttons (keyboard and screen-reader friendly).
export function StarInput({ value, onChange, error, name }) {
  return (
    <fieldset className={styles.starInput}>
      <legend>Your rating</legend>
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n}>
          <input type="radio" name={name} value={n} checked={value === n} onChange={() => onChange(n)} />
          <span aria-hidden="true">{'★'.repeat(n)}</span>
          <span className="visually-hidden">{`${n} star${n === 1 ? '' : 's'}`}</span>
        </label>
      ))}
      {error && <p className={styles.meta}>{error}</p>}
    </fieldset>
  );
}
