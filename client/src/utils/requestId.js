// One id per admin money action (a refund, a dispute decision, a refund marked
// sent). The server treats a repeat with the same id (a double-click, a request
// retried after a dropped connection) as the same action, not a second one.
export function newRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
