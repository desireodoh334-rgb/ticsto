// plural(1, 'hour') -> "1 hour", plural(48, 'hour') -> "48 hours".
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
