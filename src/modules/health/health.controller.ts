import type { Request, Response } from "express";
import mongoose from "mongoose";

/**
 * Public, read-only health check. It deliberately exposes no environment values,
 * database URI, credentials, or internal error details.
 */
export function getHealthController(_req: Request, res: Response) {
  const databaseReady = mongoose.connection.readyState === 1;
  const statusCode = databaseReady ? 200 : 503;

  return res.status(statusCode).json({
    success: databaseReady,
    data: {
      status: databaseReady ? "healthy" : "degraded",
      database: databaseReady ? "connected" : "not_connected",
      timestamp: new Date().toISOString(),
    },
  });
}
