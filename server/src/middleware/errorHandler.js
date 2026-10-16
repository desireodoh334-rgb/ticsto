import { env } from '../config/env.js';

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
      message: status >= 500 && env.isProduction ? 'Internal server error' : message,
      ...(err.fields && { fields: err.fields }),
      ...(err.quote && { quote: err.quote }),
    },
  });
}
