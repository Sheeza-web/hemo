import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import http from "http";
import { pool } from "./config/db.js";
import { attachSocketServer } from "./socket/socketAuth.js";
import { startExpiryScheduler } from "./jobs/expiryJob.js";
import { createRateLimiter } from "./middleware/rateLimit.js";
import authRoutes from "./routes/authRoutes.js";
import accountRoutes from "./routes/accountRoutes.js";
import requestRoutes from "./routes/requestRoutes.js";
import donorRoutes from "./routes/donorRoutes.js";
import matchingRoutes from "./routes/matchingRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import hospitalRoutes from "./routes/hospitalRoutes.js";
import bloodBankRoutes from "./routes/bloodBankRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import ngoRoutes from "./routes/ngoRoutes.js";
import adsRoutes from "./routes/adsRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  const generalApiLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 300,
    message: "Too many API requests. Please slow down.",
  });

  const envOrigins = (
    process.env.FRONTEND_URL || "http://localhost:5173,http://localhost:5174"
  )
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);

  const allowedOrigins =
    process.env.NODE_ENV === "production"
      ? envOrigins
      : Array.from(
          new Set([
            ...envOrigins,
            "http://localhost:5173",
            "http://localhost:5174",
          ])
        );

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    })
  );

  app.use(express.json({ limit: "1mb" }));
  app.use("/api", generalApiLimiter);
  app.use("/api/auth", authRoutes);
  app.use("/api/account", accountRoutes);
  app.use("/api/requests", requestRoutes);
  app.use("/api/donors", donorRoutes);
  app.use("/api/matching", matchingRoutes);
  app.use("/api/notifications", notificationRoutes);
  app.use("/api/hospital", hospitalRoutes);
  app.use("/api/blood-bank", bloodBankRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/ngo", ngoRoutes);
  app.use("/api/ads", adsRoutes);
  app.use("/api/ai", aiRoutes);

  // Basic homepage
  app.get("/", (req, res) => {
    res.json({
      success: true,
      message: "HEMO API is running!",
    });
  });

  // Backend health check
  app.get("/api/health", (req, res) => {
    res.json({
      success: true,
      message: "HEMO backend is working!",
      timestamp: new Date().toISOString(),
    });
  });

  // Database health check
  app.get("/api/health/db", async (req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({
        success: true,
        message: "MySQL connection successful!",
      });
    } catch (error) {
      console.error("MySQL connection error:", error.message);
      res.status(500).json({
        success: false,
        message: "Could not connect to MySQL. Check database settings.",
      });
    }
  });

  // Handle unexpected errors
  app.use((error, req, res, next) => {
    if (error?.type === "entity.too.large" || error?.status === 413) {
      return res.status(413).json({
        success: false,
        message: "Request payload too large.",
      });
    }
    if (error?.type === "entity.parse.failed" || error?.status === 400) {
      return res.status(400).json({
        success: false,
        message: "Malformed JSON request body.",
      });
    }
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  });

  return { app, allowedOrigins };
}

// Vercel detects this file as the Express entry point and invokes the
// exported app as a serverless function. Do not start a persistent listener
// or background scheduler in the serverless environment.
const { app, allowedOrigins } = createApp();
export default app;

const isMainModule =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());

if (isMainModule) {
  const server = http.createServer(app);
  const PORT = process.env.PORT || 5000;

  const io = attachSocketServer(server, allowedOrigins);
  app.locals.io = io;
  startExpiryScheduler();

  server.on("error", (err) => {
    console.error("Server listen error:", err.message);
    process.exit(1);
  });

  server.listen(PORT, () => {
    console.log(`HEMO backend running at http://localhost:${PORT}`);
  });
}
