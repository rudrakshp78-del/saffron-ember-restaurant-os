import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import type { AppConfig } from './config/env.js';
import type { RestaurantRepository } from './repositories/types.js';
import { createCustomerRouter } from './routes/customerRoutes.js';
import { createManagerRouter } from './routes/managerRoutes.js';
import { createKitchenRouter } from './routes/kitchenRoutes.js';
import { createOwnerRouter } from './routes/ownerRoutes.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { errorHandler } from './middleware/errorHandler.js';

export interface CreateAppOptions {
  config: AppConfig;
  repository: RestaurantRepository | null;
  missingEnvVars?: string[];
}

export function createApp(options: CreateAppOptions) {
  const { config, repository, missingEnvVars = [] } = options;
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (
          config.corsAllowedOrigins.includes(origin) ||
          /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)
        ) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const isTestEnv = config.nodeEnv === 'test';
  const apiLimiter = rateLimit({
    windowMs: 60_000,
    max: isTestEnv ? 5000 : 180,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const aiLimiter = rateLimit({
    windowMs: 60_000,
    max: isTestEnv ? 500 : 25,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.use('/api', apiLimiter);
  app.use('/api/customer/ai-assistant', aiLimiter);

  app.get('/api/health', (_req, res) => {
    res.status(repository ? 200 : 503).json({
      ok: Boolean(repository),
      service: 'restaurant-ordering-billing-api',
      paymentMode: 'COUNTER_ONLY_NO_ONLINE_GATEWAY',
      configured: Boolean(repository),
      missingEnvVars,
      timestamp: new Date().toISOString(),
    });
  });

  if (!repository) {
    app.use('/api/*', (_req, res) => {
      res.status(503).json({
        error: {
          code: 'SERVICE_NOT_CONFIGURED',
          message:
            'Supabase backend credentials are not configured yet. Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SESSION_HMAC_SECRET in environment variables.',
          missingEnvVars,
        },
      });
    });
    app.use(errorHandler);
    return app;
  }

  const hmacSecret =
    config.sessionHmacSecret ||
    (config.nodeEnv === 'production'
      ? (() => {
          throw new Error('SESSION_HMAC_SECRET must be set in production.');
        })()
      : crypto.randomBytes(32).toString('hex'));

  app.use('/api/auth', createAuthRouter(repository));
  app.use('/api/customer', createCustomerRouter(repository, config, hmacSecret));
  app.use('/api/manager', createManagerRouter(repository, config));
  app.use('/api/kitchen', createKitchenRouter(repository));
  app.use('/api/owner', createOwnerRouter(repository, config));

  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });

  app.use(errorHandler);
  return app;
}
