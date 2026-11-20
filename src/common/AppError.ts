export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code?: string, // stable value for the frontend, e.g. "EMAIL_TAKEN"
    public readonly details?: unknown // e.g. list of field errors from Zod
  ) {
    super(message);
    this.name = "AppError";
    Error.captureStackTrace?.(this, AppError);
  }

  // Shortcuts so controllers and services stay readable
  static badRequest(message: string, code = "BAD_REQUEST", details?: unknown) {
    return new AppError(400, message, code, details);
  }
  static unauthorized(message = "Please log in to continue", code = "UNAUTHORIZED") {
    return new AppError(401, message, code);
  }
  static forbidden(message = "You do not have permission to do this", code = "FORBIDDEN") {
    return new AppError(403, message, code);
  }
  static notFound(message = "Resource not found", code = "NOT_FOUND") {
    return new AppError(404, message, code);
  }
  static conflict(message: string, code = "CONFLICT") {
    return new AppError(409, message, code);
  }
}