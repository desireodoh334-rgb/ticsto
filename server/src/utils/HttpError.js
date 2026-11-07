// An error with an HTTP status, rendered by middleware/errorHandler.js.
// `fields` maps form field names to messages for validation errors.
// `code` (optional) is a short machine-readable reason, e.g. "email_not_verified".
export class HttpError extends Error {
  constructor(status, message, fields, { code } = {}) {
    super(message);
    this.status = status;
    if (fields) this.fields = fields;
    if (code) this.code = code;
  }
}
