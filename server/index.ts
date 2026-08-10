import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { cleanupShortAutoPostedWorkouts } from "./cleanupShortWorkouts";
import { setupVite, serveStatic, log } from "./vite";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";

// Global safety net: prevent Neon DB connection resets (or any other
// transient async errors) from crashing the whole process.
process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled promise rejection (non-fatal):', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught exception:', err.message);
  if ((err as any).code === 'ERR_USE_AFTER_CLOSE' || err.message?.includes('terminating connection')) {
    console.error('[Process] DB connection reset — continuing.');
  } else {
    process.exit(1);
  }
});

const app = express();

// ── Clerk proxy (MUST be before body parsers) ────────────────────────────────
app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());

// ── Body parsers ─────────────────────────────────────────────────────────────
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: false, limit: '50mb' }));

// ── CORS for native mobile apps (Capacitor) ──────────────────────────────────
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowedOrigins = ['capacitor://localhost', 'https://localhost', 'http://localhost'];
  if (origin && (allowedOrigins.includes(origin) || origin.includes('fayaflex.com'))) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Access-Control-Allow-Credentials', 'true');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// ── Clerk middleware (resolves session from cookie/Bearer for all requests) ───
app.use(
  clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  })),
);

// ── Cache-busting endpoint ────────────────────────────────────────────────────
app.get('/clear-cache', (req, res) => {
  res.set('Clear-Site-Data', '"cache", "cookies", "storage"');
  res.send(`
    <!DOCTYPE html>
    <html>
    <head><title>Cache Cleared</title></head>
    <body style="font-family: sans-serif; text-align: center; padding: 50px;">
      <h1>Cache Cleared!</h1>
      <p>All cached data and service workers have been cleared.</p>
      <p><a href="/">Go to FayaFlex</a></p>
      <script>
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistrations().then(registrations => {
            registrations.forEach(reg => reg.unregister());
          });
          caches.keys().then(names => {
            names.forEach(name => caches.delete(name));
          });
        }
      </script>
    </body>
    </html>
  `);
});

// ── Cache control headers ─────────────────────────────────────────────────────
app.use((req, res, next) => {
  if (req.path.startsWith('/assets/')) {
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (req.headers.accept?.includes('text/html') && !req.path.startsWith('/api')) {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  }
  next();
});

// ── Request logging ───────────────────────────────────────────────────────────
app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }
      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }
      log(logLine);
    }
  });

  next();
});

(async () => {
  try {
    console.log(`[Startup] NODE_ENV: ${process.env.NODE_ENV}`);
    console.log(`[Startup] Registering routes...`);

    const server = await registerRoutes(app);
    console.log(`[Startup] Routes registered successfully`);

    app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
      const status = err.status || err.statusCode || 500;
      const message = err.message || "Internal Server Error";
      res.status(status).json({ message });
      throw err;
    });

    if (app.get("env") === "development") {
      console.log(`[Startup] Setting up Vite for development...`);
      await setupVite(app, server);
    } else {
      console.log(`[Startup] Setting up static file serving for production...`);
      serveStatic(app);
    }
    console.log(`[Startup] Static/Vite setup complete`);

    const port = parseInt(process.env.PORT || '5000', 10);
    console.log(`[Startup] Attempting to listen on port ${port}...`);

    server.listen({
      port,
      host: "0.0.0.0",
      reusePort: true,
    }, () => {
      log(`serving on port ${port}`);
      console.log(`[Startup] Server successfully started on port ${port}`);
      cleanupShortAutoPostedWorkouts().catch((e) =>
        console.error("[Cleanup] cleanupShortAutoPostedWorkouts crashed:", e),
      );
    });
  } catch (error) {
    console.error(`[Startup] FATAL ERROR:`, error);
    process.exit(1);
  }
})();
