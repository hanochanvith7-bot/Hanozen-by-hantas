import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isGeminiConfigured } from './server/geminiClient.ts';
import { resolveBrainModel } from './server/prompts/brainPrompt.ts';
import { createBrainRouter } from './server/routes/brain.ts';
import { createDecisionsRouter } from './server/routes/decisions.ts';
import { createRisksRouter } from './server/routes/risks.ts';
import { createExecutionRouter } from './server/routes/execution.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HOST = '0.0.0.0';

function parsePort(rawPort: string | undefined): { ok: true; port: number } | { ok: false; reason: string } {
  if (rawPort === undefined || rawPort.trim().length === 0) {
    return { ok: true, port: 3000 };
  }
  const trimmed = rawPort.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, reason: 'PORT must be an integer between 1 and 65535.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 65535) {
    return { ok: false, reason: 'PORT must be an integer between 1 and 65535.' };
  }
  return { ok: true, port: parsed };
}

function parseTrustProxyHops(
  rawValue: string | undefined
): { ok: true; hops: number | false; warning?: string } {
  // Default to false so arbitrary forwarded headers are never trusted blindly.
  if (rawValue === undefined) {
    return { ok: true, hops: false };
  }
  const stripped = rawValue.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  if (stripped.length === 0) {
    return { ok: true, hops: false };
  }

  const lower = stripped.toLowerCase();
  if (
    lower === 'false' ||
    lower === 'no' ||
    lower === 'off' ||
    lower === 'none' ||
    lower === 'disabled' ||
    lower === 'null' ||
    lower === 'undefined'
  ) {
    return { ok: true, hops: false };
  }
  if (lower === 'true') {
    return {
      ok: true,
      hops: 1,
      warning: 'TRUST_PROXY_HOPS="true" is ambiguous; trusting 1 proxy hop.',
    };
  }

  if (!/^\d+$/.test(stripped)) {
    return {
      ok: true,
      hops: false,
      warning: 'TRUST_PROXY_HOPS must be a non-negative integer; defaulting to disabled (0 hops).',
    };
  }
  const hops = Number(stripped);
  if (!Number.isSafeInteger(hops) || hops < 0 || hops > 10) {
    return {
      ok: true,
      hops: false,
      warning: 'TRUST_PROXY_HOPS must be an integer between 0 and 10; defaulting to disabled (0 hops).',
    };
  }
  return { ok: true, hops: hops === 0 ? false : hops };
}

function resolveRuntimeMode(): { ok: true; isProduction: boolean; warning?: string } | { ok: false; reason: string } {
  const rawEnv = process.env.NODE_ENV;
  if (rawEnv === undefined || rawEnv.trim().length === 0) {
    if (process.env.npm_lifecycle_event === 'start') {
      return {
        ok: true,
        isProduction: true,
        warning: 'NODE_ENV is unset under npm start; defaulting to production static serving.',
      };
    }
    return { ok: true, isProduction: false };
  }
  const normalized = rawEnv.trim().toLowerCase();
  if (normalized === 'production') {
    return { ok: true, isProduction: true };
  }
  if (normalized === 'development' || normalized === 'test') {
    return { ok: true, isProduction: false };
  }
  return {
    ok: false,
    reason: 'NODE_ENV must be one of: production, development, or test.',
  };
}

function isLoopbackHost(hostname: string | undefined): boolean {
  if (!hostname) {
    return true;
  }
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

async function startServer(): Promise<void> {
  const portResult = parsePort(process.env.PORT);
  if (!portResult.ok) {
    console.error(`Failed to start HANOZEN server: ${portResult.reason}`);
    process.exit(1);
    return;
  }
  const PORT = portResult.port;

  const trustProxyResult = parseTrustProxyHops(process.env.TRUST_PROXY_HOPS);
  if (trustProxyResult.warning) {
    console.warn(`HANOZEN startup warning: ${trustProxyResult.warning}`);
  }

  const modeResult = resolveRuntimeMode();
  if (!modeResult.ok) {
    console.error(`Failed to start HANOZEN server: ${modeResult.reason}`);
    process.exit(1);
    return;
  }
  const { isProduction } = modeResult;
  if (modeResult.warning) {
    console.warn(`HANOZEN startup warning: ${modeResult.warning}`);
  }

  const initialModelCheck = resolveBrainModel();
  if (!initialModelCheck.ok) {
    console.warn(
      'HANOZEN startup warning: GEMINI_BRAIN_MODEL is invalid; AI endpoints will return 503 until corrected.'
    );
  }

  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', trustProxyResult.hops);

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    if (isProduction) {
      res.setHeader('X-Frame-Options', 'DENY');
      if (req.secure && !isLoopbackHost(req.hostname)) {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      }
    } else if (req.path.startsWith('/api')) {
      res.setHeader('X-Frame-Options', 'DENY');
    } else {
      // Allow AI Studio preview framing in development while preventing arbitrary third-party framing.
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://aistudio.google.com");
    }

    next();
  });

  // Mount AI routes before the global 100kb JSON parser so strict 32kb limits and error handlers run first.
  app.use('/api/ai/brain', createBrainRouter());
  app.use('/api/ai/decisions', createDecisionsRouter());
  app.use('/api/ai/risks', createRisksRouter());
  app.use('/api/ai/execution', createExecutionRouter());
  app.use(express.json({ limit: '100kb' }));

  // Global safe JSON/body parser error handler for other /api routes
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const record = err as Record<string, unknown>;
    if (record?.type === 'entity.too.large' || record?.status === 413) {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    if (err instanceof SyntaxError || record?.type === 'entity.parse.failed' || record?.status === 400) {
      res.status(400).json({ error: 'Request body must be valid JSON.' });
      return;
    }
    res.status(500).json({ error: 'Internal server error.' });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      status: 'ok',
      service: 'hanozen-backend',
      geminiConfigured: isGeminiConfigured(),
      modelConfigValid: resolveBrainModel().ok,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  let viteServer: { close: () => Promise<void> } | null = null;

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');

    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(indexHtmlPath);
      });
    } else {
      app.get('*', (_req: Request, res: Response) => {
        res.status(503).json({
          error: 'Production build not found. Run npm run build first.',
        });
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  }

  const SHUTDOWN_TIMEOUT_MS = 10_000;
  let isShuttingDown = false;
  let serverStarted = false;

  const server = app.listen(PORT, HOST, () => {
    serverStarted = true;
    console.log(
      `HANOZEN server listening on http://localhost:${PORT} (${isProduction ? 'production' : 'development'})`
    );
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (!serverStarted) {
      if (err.code === 'EADDRINUSE') {
        console.error(`Failed to start HANOZEN server: port ${PORT} is already in use.`);
      } else if (err.code === 'EACCES') {
        console.error(`Failed to start HANOZEN server: permission denied for port ${PORT}.`);
      } else {
        console.error(`Failed to start HANOZEN server: ${err.code || err.name || 'Startup error'}.`);
      }
    } else {
      console.error(`HANOZEN server error: ${err.code || err.name || 'Server error'}.`);
    }

    if (viteServer) {
      void viteServer.close().catch(() => undefined).finally(() => process.exit(1));
      return;
    }
    process.exit(1);
  });

  const gracefulShutdown = (signal: NodeJS.Signals): void => {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;
    console.log(`Received ${signal}; shutting down HANOZEN server gracefully...`);

    const forceTimer = setTimeout(() => {
      console.error(`Forced shutdown after ${SHUTDOWN_TIMEOUT_MS}ms timeout.`);
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    server.close((closeErr?: Error) => {
      void (async () => {
        if (viteServer) {
          try {
            await viteServer.close();
          } catch {
            // Ignore Vite close errors during shutdown
          }
        }
        clearTimeout(forceTimer);
        if (closeErr) {
          console.error('Error while closing HANOZEN HTTP server.');
          process.exit(1);
        }
        console.log('HANOZEN server closed cleanly.');
        process.exit(0);
      })();
    });

    // Release idle keep-alive sockets immediately while allowing in-flight requests to finish.
    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err: unknown) => {
  const safeReason =
    err instanceof Error ? (err.name || 'Startup error') : 'Unknown error';
  console.error(`Failed to start HANOZEN server: ${safeReason}.`);
  process.exit(1);
});
