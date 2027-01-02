const dotenv = require("dotenv");
dotenv.config();

const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const connectDB = require("./config/db");
const { protect } = require("./middleware/authMiddleware");
const { notFound, errorHandler } = require("./middleware/errorMiddleware");
const { getDashboard } = require("./controllers/progressController");

const authRoutes = require("./routes/authRoutes");
const progressRoutes = require("./routes/progressRoutes");
const activityRoutes = require("./routes/activityRoutes");
const bookmarkRoutes = require("./routes/bookmarkRoutes");
const learningRoutes = require("./routes/learningRoutes");

function buildAllowedOrigins() {
  const raw = process.env.CLIENT_URL || "http://localhost:5173";
  const origins = new Set(
    raw
      .split(",")
      .map((item) => item.trim().replace(/\/$/, ""))
      .filter(Boolean)
  );

  // In development, allow matching localhost <-> 127.0.0.1 origin pairs
  if (process.env.NODE_ENV !== "production") {
    for (const origin of [...origins]) {
      try {
        const parsed = new URL(origin);
        if (parsed.hostname === "localhost") {
          origins.add(`${parsed.protocol}//127.0.0.1${parsed.port ? `:${parsed.port}` : ""}`);
        } else if (parsed.hostname === "127.0.0.1") {
          origins.add(`${parsed.protocol}//localhost${parsed.port ? `:${parsed.port}` : ""}`);
        }
      } catch {
        // Ignore invalid origin entries
      }
    }
  }

  return origins;
}

function createApp() {
  const app = express();
  const allowedOrigins = buildAllowedOrigins();
  const stateChangingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

  // CORS configured to accept credentials (HttpOnly cookie) only from allowed frontend URLs
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalizedOrigin = origin.replace(/\/$/, "");
        if (allowedOrigins.has(normalizedOrigin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization"],
    })
  );

  // Basic CSRF guard for cookie-authenticated browser requests
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (stateChangingMethods.has(req.method) && origin) {
      const normalizedOrigin = origin.replace(/\/$/, "");
      if (!allowedOrigins.has(normalizedOrigin)) {
        return res.status(403).json({
          success: false,
          message: "Cross-origin request blocked",
        });
      }
    }
    next();
  });

  app.use(express.json({ limit: "100kb" }));

  // Lightweight request logger (never logs passwords or cookies)
  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      const durationMs = Date.now() - start;
      console.log(
        `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${durationMs}ms)`
      );
    });
    next();
  });

  // Lightweight readiness check for Render cold-start wake-up
  app.get("/api/health", (_req, res) => {
    const isDbReady = mongoose.connection.readyState === 1;
    const timestamp = new Date().toISOString();

    if (!isDbReady) {
      return res.status(503).json({
        success: false,
        status: "starting",
        timestamp,
      });
    }

    return res.status(200).json({
      success: true,
      status: "ready",
      timestamp,
    });
  });

  // Feature routes
  app.use("/api/auth", authRoutes);
  app.use("/api/progress", progressRoutes);
  app.use("/api/activity", activityRoutes);
  app.use("/api/bookmarks", bookmarkRoutes);
  app.use("/api/learning", learningRoutes);
  app.get("/api/dashboard", protect, getDashboard);

  // Error handling
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

async function startServer() {
  const port = Number(process.env.PORT) || 5000;

  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is missing. Copy .env.example to .env and set JWT_SECRET.");
  }

  await connectDB();

  const app = createApp();
  app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
    console.log(`CORS allowed origin: ${process.env.CLIENT_URL || "http://localhost:5173"}`);
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error("Failed to start server:", err.message);
    process.exit(1);
  });
}

module.exports = { createApp, startServer };
