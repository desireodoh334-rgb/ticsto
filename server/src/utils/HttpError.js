// An error with an HTTP status, rendered by middleware/errorHandler.js.
// `fields` maps form field names to messages for validation errors.
export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    if (fields) this.fields = fields;
  }
}
