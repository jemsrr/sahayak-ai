import { badRequest } from './httpError.js';

/** Validates req.body against a zod schema and replaces it with the parsed (typed, trimmed) value. */
export const validateBody = (schema) => (req, _res, next) => {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) {
    const issues = result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
    const first = issues[0];
    return next(badRequest(first ? `${first.path ? `${first.path}: ` : ''}${first.message}` : 'Invalid request', issues));
  }
  req.body = result.data;
  next();
};
