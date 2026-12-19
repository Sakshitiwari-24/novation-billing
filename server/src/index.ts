import fs from "node:fs";
import path from "node:path";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env";
import { correlationIdMiddleware, createRateLimiter } from "./middleware/security";
import authRoutes from "./routes/auth.routes";
import adminRoutes from "./routes/admin.routes";
import customerRoutes from "./routes/customer.routes";
import vendorRoutes from "./routes/vendor.routes";
import inventoryRoutes from "./routes/inventory.routes";
import salesRoutes from "./routes/sales.routes";
import purchaseRoutes from "./routes/purchase.routes";
import accountsRoutes from "./routes/accounts.routes";
import reportsRoutes from "./routes/reports.routes";
import platformAdminRoutes from "./routes/platformAdmin.routes";
import { runDailySubscriptionLifecycleJob } from "./lib/subscription";

export const app = express();

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(correlationIdMiddleware);
const allowedOrigins = env.corsOrigin
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
if (process.env.VERCEL_URL) {
  allowedOrigins.push(`https://${process.env.VERCEL_URL}`);
}
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin) || (process.env.VERCEL === "1" && origin.endsWith(".vercel.app"))) {
        cb(null, true);
      } else {
        cb(null, allowedOrigins[0] || true);
      }
    },
    credentials: true,
  })
);
app.use(express.json({ limit: "15mb" }));
app.use(morgan("dev"));

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many authentication attempts. Please wait 15 minutes.",
});
const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 600,
  message: "Rate limit exceeded. Please slow down.",
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "NovationBilling API", timestamp: new Date().toISOString() });
});

app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register-firm", authLimiter);
app.use("/api/auth/forgot-password", authLimiter);
app.use("/api", apiLimiter);

app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/vendors", vendorRoutes);
app.use("/api/inventory", inventoryRoutes);
app.use("/api/sales", salesRoutes);
app.use("/api/purchases", purchaseRoutes);
app.use("/api/accounts", accountsRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/platform-admin", platformAdminRoutes);

app.post("/api/cron/daily-lifecycle", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization;
  if (secret && auth !== `Bearer ${secret}`) {
    res.status(401).json({ error: "Unauthorized cron trigger" });
    return;
  }
  const summary = await runDailySubscriptionLifecycleJob("vercel-cron@system");
  res.json(summary);
});

if (process.env.VERCEL !== "1") {
  const clientDistDir = path.resolve(__dirname, "../../client/dist");
  const indexHtml = path.join(clientDistDir, "index.html");
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(clientDistDir));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) {
        next();
        return;
      }
      res.sendFile(indexHtml);
    });
  }
}

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("Unhandled error:", err);
  const isProd = process.env.NODE_ENV === "production";
  res.status(500).json({ error: isProd ? "Internal server error" : err.message || "Internal server error" });
});

if (require.main === module) {
  app.listen(env.port, () => {
    console.log(`NovationBilling API running on http://localhost:${env.port}`);
    if (process.env.VERCEL !== "1") {
      // Run daily subscription lifecycle check every 24h in persistent Node deployments
      setInterval(() => {
        runDailySubscriptionLifecycleJob("scheduler@node").catch((e) =>
          console.error("Daily lifecycle job error:", e)
        );
      }, 24 * 60 * 60 * 1000);
    }
  });
}
