// plural(1, 'hour') -> "1 hour", plural(48, 'hour') -> "48 hours".
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// History notes are stored as written. Ones saved before plural() existed can
// read "1 hours"; this fixes them when shown.
export const fixStoredPlurals = (text) => (typeof text === 'string' ? text.replace(/\b1 (hour|day|minute|order|item)s\b/g, '1 $1') : text);
