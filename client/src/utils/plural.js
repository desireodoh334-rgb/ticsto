// plural(1, 'hour') -> "1 hour", plural(48, 'hour') -> "48 hours".
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// "48 hours", or the fallback when the number is missing.
export const pluralOr = (n, one, fallback) => (Number.isFinite(n) ? plural(n, one) : fallback);
