// Throwable error with an HTTP status; the central errorHandler turns it into a JSON response
export class ApiError extends Error {
  constructor(statusCode, message, extra = {}) {
    super(message);
    this.statusCode = statusCode;
    Object.assign(this, extra);
  }
}
