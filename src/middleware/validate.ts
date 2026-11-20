import type { RequestHandler } from "express";
import type { ZodType } from "zod";
import { AppError } from "../common/AppError.js";

type Schemas = {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
};

type FieldIssue = { field: string; message: string };

const LOCATIONS = ["body", "query", "params"] as const;

// Usage: router.get("/", validate({ query: listProductsQuery }), controller)
export function validate(schemas: Schemas): RequestHandler {
  return async (req, _res, next) => {
    try {
      const issues: FieldIssue[] = [];

      for (const location of LOCATIONS) {
        const schema = schemas[location];
        if (!schema) continue;

        // Missing JSON body becomes {} so the error says which field is missing,
        // not "expected object, received undefined"
        const input = location === "body" ? (req.body ?? {}) : req[location];

        // safeParseAsync supports both normal and async refinements
        const result = await schema.safeParseAsync(input);

        if (!result.success) {
          // Collect problems from every location so the client sees them all at once.
          // Fields are prefixed with the location: "body.email", "query.page", "params.id"
          issues.push(
            ...result.error.issues.map((issue) => ({
              field: [location, ...issue.path].map(String).join("."),
              message: issue.message,
            }))
          );
          continue;
        }

        if (location === "body") {
          req.body = result.data;
        } else {
          // defineProperty works on Express 4 and 5 (req.query is read-only in Express 5)
          Object.defineProperty(req, location, {
            value: result.data,
            writable: true,
            configurable: true,
            enumerable: true,
          });
        }
      }

      if (issues.length > 0) {
        return next(
          new AppError(400, "Request validation failed", "VALIDATION_ERROR", issues)
        );
      }

      next();
    } catch (error) {
      // A bug inside a schema (not bad user input) goes to errorHandler as a 500
      next(error);
    }
  };
}

// Kept so existing code using validateBody still works
export const validateBody = (schema: ZodType): RequestHandler =>
  validate({ body: schema });