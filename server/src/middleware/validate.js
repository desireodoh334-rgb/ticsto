import { HttpError } from '../utils/HttpError.js';

// Validates req.body against a zod schema and replaces it with the parsed
// value, so unknown fields (e.g. "role") never reach the handlers.
// `extraChecks(req)` may return more field errors (e.g. a missing upload), so
// every problem is reported at once.
export function validateBody(schema, extraChecks) {
  return async (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    const fields = extraChecks ? { ...(await extraChecks(req)) } : {};
    if (!result.success) {
      for (const issue of result.error.issues) {
        const key = issue.path.join('.') || '_';
        fields[key] ??= issue.message;
      }
    }
    if (Object.keys(fields).length) {
      return next(new HttpError(400, 'Please check the highlighted fields.', fields));
    }
    req.body = result.data;
    next();
  };
}
