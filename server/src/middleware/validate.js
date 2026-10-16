import { HttpError } from '../utils/HttpError.js';

// Validates req.body against a zod schema and replaces it with the parsed
// value, so unknown fields (e.g. "role") never reach the handlers.
export function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const fields = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join('.') || '_';
        fields[key] ??= issue.message;
      }
      return next(new HttpError(400, 'Please check the highlighted fields.', fields));
    }
    req.body = result.data;
    next();
  };
}
