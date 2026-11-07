const BASE_URL = (import.meta.env?.VITE_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(status, message, fields = {}, code) {
    super(message);
    this.status = status;
    this.fields = fields;
    // A short reason from the API when it sends one, e.g. "link_expired"
    if (code) this.code = code;
  }
}

// Text that is safe to show people. Messages from the TICSTO API are written
// for them; anything else (e.g. a bug in a page: "Cannot read properties of
// undefined") gets a plain message instead.
export const errorText = (err) => (err instanceof ApiError && err.message ? err.message : 'Something went wrong. Please try again.');

async function send(path, { method = 'GET', body } = {}) {
  const isForm = body instanceof FormData;
  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      credentials: 'include',
      // FormData sets its own multipart Content-Type.
      headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new ApiError(0, 'We couldn’t reach TICSTO. Check your connection and try again.');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error?.message || 'Something went wrong. Please try again.', data?.error?.fields, data?.error?.code);
  }
  return res;
}

// JSON request to the TICSTO API. The session cookie is sent automatically.
// `body` may be a plain object (sent as JSON) or FormData (for file uploads).
export async function api(path, options) {
  const res = await send(path, options);
  return res.status === 204 ? null : res.json();
}

// Downloads a file (e.g. a private document for an admin) as a Blob.
export async function apiBlob(path) {
  return (await send(path)).blob();
}
