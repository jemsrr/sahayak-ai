import multer from 'multer';
import { env } from '../config/env.js';
import { AIError, describeAIError } from '../services/ai/index.js';

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (res.headersSent) {
    // e.g. failure in the middle of an SSE stream — the route already reported it.
    return res.end();
  }

  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let code;

  if (err instanceof AIError) {
    status = err.code === 'not_configured' ? 400 : 502;
    message = describeAIError(err);
    code = err.code;
  } else if (err.name === 'ValidationError') {
    status = 400;
    message = Object.values(err.errors || {})[0]?.message || message;
  } else if (err.name === 'CastError') {
    status = 400;
    message = `Invalid ${err.path}.`;
  } else if (err.code === 11000) {
    status = 409;
    message = 'That already exists.';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Invalid JSON body.';
  } else if (err instanceof multer.MulterError) {
    status = 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 10 MB).' : err.message;
  }

  if (status >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, err);
    if (env.isProd) message = 'Something went wrong on our side.';
  }

  res.status(status).json({ error: message, ...(code && { code }), ...(err.details && { details: err.details }) });
}

export function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}
