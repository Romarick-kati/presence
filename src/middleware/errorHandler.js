import { ApiError } from '../utils/ApiError.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ message: `No route ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof ApiError) {
    return res.status(err.statusCode).json({ message: err.message, details: err.details });
  }

  // Prisma unique-constraint violations (e.g. duplicate email or duplicate
  // RSVP hitting the @@unique([userId, eventId]) constraint as a fallback
  // to the explicit application-level check).
  if (err.code === 'P2002') {
    return res.status(409).json({ message: 'This record already exists.' });
  }
  if (err.code === 'P2025') {
    return res.status(404).json({ message: 'Resource not found.' });
  }

  // eslint-disable-next-line no-console
  console.error(err);
  const isDev = process.env.NODE_ENV === 'development';
  res.status(500).json({
    message: 'Something went wrong on our end. Please try again.',
    ...(isDev && { debug: err.message }),
  });
}
