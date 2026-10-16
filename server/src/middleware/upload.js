import multer from 'multer';
import { HttpError } from '../utils/HttpError.js';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

// Parses multipart form data into memory (files are small and are encrypted
// before they're written anywhere). `fields` = [{ name, maxCount }].
export function uploadFiles(fields) {
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: fields.reduce((n, f) => n + f.maxCount, 0), fields: 40, fieldSize: 10 * 1024 },
  }).fields(fields);

  return (req, res, next) =>
    parse(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(new HttpError(400, 'Please check the highlighted fields.', { [err.field]: 'File must be 5 MB or smaller.' }));
      }
      if (err instanceof multer.MulterError) return next(new HttpError(400, 'The upload could not be read. Please try again.'));
      next(err);
    });
}
