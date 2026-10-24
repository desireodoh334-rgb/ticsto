// What the order page does after a payment check fails.

// Waits between automatic re-checks when the payment provider can't be reached.
export const RETRY_DELAYS_MS = [2000, 4000, 8000, 15000, 30000];

// No answer, or a server/provider error: worth retrying. 4xx answers are final.
export const isTemporary = (err) => err.status === 0 || err.status >= 500;

// 'paid'     the order is already paid (e.g. the webhook got there first): show success, no error
// 'retry'    try again after RETRY_DELAYS_MS[attempt]
// 'checking' out of retries: say we're still checking, offer "Check again"
// 'error'    a final answer from the server (e.g. a payment for another order)
export function afterVerifyError(err, checkout, attempt) {
  if (checkout?.status === 'paid') return 'paid';
  if (!isTemporary(err)) return 'error';
  return attempt < RETRY_DELAYS_MS.length ? 'retry' : 'checking';
}
