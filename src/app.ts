import express from "express";
import { randomUUID } from "node:crypto";
import { logger, runWithRequestId } from "./common/logger.js";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";
import { allowedOrigins, env } from "./config/env.js";
import { AppError } from "./common/AppError.js";
import { errorHandler } from "./middleware/errorHandler.js";
import apiRouter from "./routes/index.js";
import { apiRateLimiter, webhookRateLimiter } from "./middleware/rateLimiter.js";

const app = express();
const requestMetrics = { total: 0, errors: 0, totalDurationMs: 0 };


app.disable("x-powered-by");

// Structured request logs with correlation IDs. Never log bodies, cookies, or auth headers.
app.use((req, res, next) => {
  const requestId = req.header("x-request-id")?.slice(0, 120) || randomUUID();
  const startedAt = Date.now();
  res.setHeader("x-request-id", requestId);
  res.on("finish", () => {
    const durationMs = Date.now() - startedAt;
    requestMetrics.total += 1;
    requestMetrics.totalDurationMs += durationMs;
    if (res.statusCode >= 500) requestMetrics.errors += 1;
    logger.info("http_request", { requestId, method: req.method, path: req.path, statusCode: res.statusCode, durationMs });
  });
  runWithRequestId(requestId, () => next());
});

// Trust only the configured number of deployment proxies.
app.set("trust proxy", env.TRUST_PROXY);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(
        new AppError(403, "Origin not allowed", "ORIGIN_NOT_ALLOWED"),
      );
    },
    credentials: true,
  }),
);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      imgSrc: ["'self'", "data:", "https://res.cloudinary.com"],
      scriptSrc: ["'self'", "https://checkout.razorpay.com"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      connectSrc: ["'self'", "https://api.razorpay.com", "wss:", "https:"],
      fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
    },
  },
}));
app.use("/api", apiRateLimiter);

app.use(
  "/api/v1/payments/webhook",
  webhookRateLimiter,
  express.raw({
    type: "application/json",
    limit: "1mb",
    verify(req, _res, buffer) {
      (req as typeof req & { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
    },
  }),
);

app.use(
  express.json({
    limit: "1mb",
  }),
);

app.use(express.urlencoded({ extended: false, limit: "1mb" }));
app.use(cookieParser());

// Liveness must not depend on downstream services; readiness does.
app.get("/api/livez", (_req, res) => res.status(200).json({ success: true, status: "alive" }));
app.get("/api/readyz", (_req, res) => {
  const databaseConnected = mongoose.connection.readyState === 1;
  return res.status(databaseConnected ? 200 : 503).json({ success: databaseConnected, status: databaseConnected ? "ready" : "not_ready", dependencies: { mongodb: databaseConnected ? "ready" : "unavailable" } });
});
app.get("/api/metrics", (req, res) => {
  const expected = env.METRICS_TOKEN;
  if (env.NODE_ENV === "production" && (!expected || req.get("authorization") !== `Bearer ${expected}`)) return res.sendStatus(404);
  res.type("text/plain").send(`# HELP nexto_http_requests_total Total completed HTTP requests\n# TYPE nexto_http_requests_total counter\nnexto_http_requests_total ${requestMetrics.total}\n# HELP nexto_http_5xx_total Total HTTP 5xx responses\n# TYPE nexto_http_5xx_total counter\nnexto_http_5xx_total ${requestMetrics.errors}\n# HELP nexto_http_duration_ms_total Sum of completed request durations in milliseconds\n# TYPE nexto_http_duration_ms_total counter\nnexto_http_duration_ms_total ${requestMetrics.totalDurationMs}\n`);
});

// Compatibility health endpoint retained for existing hosting probes.
app.get("/api/health", (_req, res) => {
  const databaseConnected = mongoose.connection.readyState === 1;

  return res.status(databaseConnected ? 200 : 503).json({
    success: databaseConnected,
    status: databaseConnected ? "healthy" : "unavailable",
    database: databaseConnected ? "connected" : "disconnected",
  });
});

// All versioned feature routes are available under /api/v1.
app.use("/api/v1", apiRouter);

// Handle requests that do not match a registered route.
app.use((_req, _res, next) => {
  next(new AppError(404, "Route not found", "NOT_FOUND"));
});

// Error handler must remain last.
app.use(errorHandler);

export default app;
