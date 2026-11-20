import type { ErrorRequestHandler } from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { AppError } from "../common/AppError.js";
import { env } from "../config/env.js";
import { logger } from "../common/logger.js";

type FieldIssue = { field: string; message: string };

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  // FIX: if the response has already started, let Express close the connection
  if (res.headersSent) return next(error);

  let status = 500;
  let message = "Internal server error";
  let code = "INTERNAL_ERROR";
  let details: unknown;

  // Errors thrown by express.json() carry a "type" string
  const bodyErrorType = (error as { type?: string } | null)?.type;

  if (error instanceof AppError) {
    status = error.statusCode;
    message = error.message;
    code = error.code ?? "APPLICATION_ERROR";
    details = error.details; // FIX: pass through details from AppError
  } else if (error instanceof ZodError) {
    status = 400;
    message = "Request validation failed";
    code = "VALIDATION_ERROR";
    // FIX: tell the frontend which field failed
    details = error.issues.map((issue): FieldIssue => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
  } else if (error instanceof mongoose.Error.ValidationError) {
    status = 400;
    message = "Database validation failed";
    code = "DATABASE_VALIDATION_ERROR";
    details = Object.values(error.errors).map((e): FieldIssue => ({
      field: e.path,
      message: e.message,
    }));
  } else if (error instanceof mongoose.Error.CastError) {
    status = 400;
    message = "Invalid resource identifier";
    code = "INVALID_ID";
  } else if (error instanceof jwt.TokenExpiredError) {
    // FIX: must be checked before jwt.JsonWebTokenError, because it is a subclass
    status = 401;
    message = "Session expired, please log in again";
    code = "TOKEN_EXPIRED";
  } else if (error instanceof jwt.JsonWebTokenError) {
    // FIX: invalid tokens are 401, not 500
    status = 401;
    message = "Invalid token, please log in again";
    code = "INVALID_TOKEN";
  } else if (bodyErrorType === "entity.parse.failed") {
    // FIX: malformed JSON from the client
    status = 400;
    message = "Malformed JSON in request body";
    code = "INVALID_JSON";
  } else if (bodyErrorType === "entity.too.large") {
    // FIX: body bigger than the express.json limit
    status = 413;
    message = "Request body is too large";
    code = "PAYLOAD_TOO_LARGE";
  } else if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  ) {
    status = 409;
    message = "A record with this value already exists";
    code = "DUPLICATE_RECORD";
    // Field names only. Never echo the duplicate value back.
    const keyPattern = (error as { keyPattern?: Record<string, unknown> }).keyPattern;
    if (keyPattern) {
      details = Object.keys(keyPattern).map((field): FieldIssue => ({
        field,
        message: "already in use",
      }));
    }
  }

  if (status >= 500) {
    logger.error("http_request_failed", { statusCode: status, message: error instanceof Error ? error.message : "unknown" });
  }

  res.status(status).json({
    success: false,
    // Keep a top-level message for clients that display Axios response errors
    // directly, while retaining the structured `error` contract.
    message,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
      ...(env.NODE_ENV === "development" &&
        status >= 500 && {
          debug: error instanceof Error ? error.message : undefined,
        }),
    },
  });
};
