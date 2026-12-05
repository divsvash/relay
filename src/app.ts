import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, type AppConfig } from './config.js';
import { createDb, runMigrations } from './db/client.js';
import { AppError, zodErrorBody } from './lib/errors.js';
import { ZodError } from 'zod';
import { defaultEmailGenerator, type EmailGenerator } from './services/emailGenerator.js';
import { createMailer, type Mailer } from './services/mailer.js';
import type { MatchWeights } from './services/matching.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerDiscoverRoutes } from './routes/discover.js';
import { registerDraftRoutes } from './routes/drafts.js';
import { registerOutreachRoutes } from './routes/outreach.js';
import { registerProfileRoutes } from './routes/profile.js';
import type { RouteContext } from './routes/types.js';

export interface BuildAppOptions {
  config?: AppConfig;
  databasePath?: string;
  mailer?: Mailer;
  emailGenerator?: EmailGenerator;
  weights?: MatchWeights;
  logger?: boolean | object;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const config: AppConfig = options.config ?? {
    ...loadConfig(),
    ...(options.databasePath ? { databasePath: options.databasePath } : {}),
  };

  const created = createDb(config.databasePath);
  runMigrations(created);

  const app = Fastify({
    logger: options.logger ?? { level: config.logLevel },
  });

  const ctx: RouteContext = {
    db: created.db,
    config,
    mailer: options.mailer ?? createMailer(config.smtp, config.testEmail),
    emailGenerator: options.emailGenerator ?? defaultEmailGenerator,
    ...(options.weights ?? config.matchWeights ? { weights: options.weights ?? config.matchWeights } : {}),
  };

  await app.register(cors, {
    origin: ctx.config.corsOrigins.length === 1 ? (ctx.config.corsOrigins[0] as string) : ctx.config.corsOrigins,
  });
  await app.register(multipart, {
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  });

  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

  // Serve the built frontend (frontend/dist) from this same service when it
  // exists, with an SPA fallback for non-API routes. API behaviour is
  // unchanged: unknown /api/* paths still return the JSON 404 envelope.
  const frontendDist = [
    join(process.cwd(), 'frontend', 'dist'),
    resolve(dirname(fileURLToPath(import.meta.url)), '../frontend/dist'),
  ].find((candidate) => existsSync(join(candidate, 'index.html')));
  if (frontendDist) {
    await app.register(fastifyStatic, { root: frontendDist, prefix: '/', wildcard: false });
    app.setNotFoundHandler(async (req, reply) => {
      if (req.url.startsWith('/api/') || req.url === '/health') {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Route not found' },
        });
      }
      return reply.sendFile('index.html');
    });
  }

  registerProfileRoutes(app, ctx);
  registerDiscoverRoutes(app, ctx);
  registerDraftRoutes(app, ctx);
  registerOutreachRoutes(app, ctx);
  registerDashboardRoutes(app, ctx);

  app.setErrorHandler((error, req, reply) => {
    if (error instanceof AppError) {
      req.log.warn({ code: error.code, statusCode: error.statusCode }, error.message);
      return reply.status(error.statusCode).send({
        success: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      });
    }
    if (error instanceof ZodError) {
      const body = zodErrorBody(error);
      return reply.status(400).send({ success: false, error: body });
    }
    const fastifyError = error as { statusCode?: number; code?: string; message?: string };
    if (
      fastifyError.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' ||
      fastifyError.code === 'FST_INVALID_MULTIPART_CONTENT_TYPE'
    ) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'NO_FILE',
          message: 'Expected a multipart/form-data request with a PDF file field named "file".',
        },
      });
    }
    if (fastifyError.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.status(413).send({
        success: false,
        error: { code: 'FILE_TOO_LARGE', message: 'Uploaded file exceeds the 10 MB limit.' },
      });
    }
    const statusCode = fastifyError.statusCode && fastifyError.statusCode >= 400 ? fastifyError.statusCode : 500;
    if (statusCode >= 500) {
      req.log.error(error);
      return reply.status(500).send({
        success: false,
        error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
      });
    }
    return reply.status(statusCode).send({
      success: false,
      error: { code: fastifyError.code ?? 'REQUEST_ERROR', message: fastifyError.message ?? 'Request failed' },
    });
  });

  app.addHook('onClose', async () => {
    created.sqlite.close();
  });

  return app;
}
