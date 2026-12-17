import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import staffAuthRoutes from './routes/staffAuth.routes';
import adminRosterRoutes from './routes/adminRoster.routes';
import adminGovernanceRoutes from './routes/adminGovernance.routes';
import studentAuthRoutes from './routes/studentAuth.routes';
import vendorRoutes from './routes/vendor.routes';
import extendedRoutes from './routes/extended.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  const allowedOrigins = env.corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        if (
          allowedOrigins.some((pattern) => {
            if (!pattern.startsWith('https://*.') && !pattern.startsWith('http://*.')) return false;
            const suffix = pattern.replace(/^https?:\/\/\*/, '');
            return origin.endsWith(suffix);
          })
        ) {
          callback(null, true);
          return;
        }
        if (
          env.nodeEnv !== 'production' &&
          /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$|^https:\/\/[a-z0-9.-]+\.(trycloudflare\.com|lhr\.life|ngrok-free\.app)$/i.test(
            origin
          )
        ) {
          callback(null, true);
          return;
        }
        callback(new Error(`CORS blocked origin: ${origin}`));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'mess-pass-api',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/staff', staffAuthRoutes);
  app.use('/api/admin', adminRosterRoutes);
  app.use('/api/admin', adminGovernanceRoutes);
  app.use('/api/vendor', vendorRoutes);
  app.use('/api', studentAuthRoutes);
  app.use('/api', extendedRoutes);

  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Unhandled API Error]', err);
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Something went wrong on the server. Please try again.',
    });
  });

  return app;
}
