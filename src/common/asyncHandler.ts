
import type {
  Request,
  Response,
  NextFunction,
  RequestHandler,
} from "express";

// Wrap an async controller and forward errors to Express error middleware.
export function asyncHandler(
  handler: (
    req: Request,
    res: Response,
    next: NextFunction
  ) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}
