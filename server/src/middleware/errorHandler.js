import { HttpError } from '../utils/HttpError.js';

export const SERVER_ERROR_MESSAGE = 'Something went wrong on our side. Please try again in a moment.';

export function notFound(req, res) {
  res.status(404).json({ error: { message: `Not found: ${req.method} ${req.originalUrl}` } });
}

// Express 5 forwards errors from async handlers here automatically.
// The 4-argument signature is what marks this as an error handler.
export function errorHandler(err, _req, res, _next) {
  const status = err.status || err.statusCode || 500;
  let message = err.message;

  // Malformed JSON body
  if (err.type === 'entity.parse.failed') message = 'The request body is not valid JSON.';

  if (status >= 500) console.error(err);

  res.status(status).json({
    error: {
      // Unexpected errors are logged above; their text (e.g. "Cannot read
      // properties of undefined") is never shown to people. HttpErrors
      // carry messages written for them.
      message: status >= 500 && !(err instanceof HttpError) ? SERVER_ERROR_MESSAGE : message,
      ...(err.fields && { fields: err.fields }),
      ...(err instanceof HttpError && err.code && { code: err.code }),
      ...(err.quote && { quote: err.quote }),
    },
  });
}
