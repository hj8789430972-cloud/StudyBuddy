import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { getDb } from './db/database.js';
import { ensureSeedData } from './db/seed.js';
import authRoutes from './routes/auth.js';
import documentRoutes from './routes/documents.js';
import chatRoutes from './routes/chat.js';
import quizRoutes from './routes/quizzes.js';
import recommendationRoutes from './routes/recommendations.js';
import dashboardRoutes from './routes/dashboard.js';

export function createApp({ seed = true } = {}) {
  getDb();
  if (seed) {
    ensureSeedData();
  }

  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false
    })
  );
  app.use(
    cors({
      origin: config.nodeEnv === 'production' ? true : config.clientOrigin,
      credentials: true
    })
  );
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'StudyBuddy API',
      aiMode: config.isMockAiMode ? 'mock' : 'claude',
      model: config.isMockAiMode ? 'mock-local-engine' : config.claudeModel,
      timestamp: new Date().toISOString()
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/quizzes', quizRoutes);
  app.use('/api/recommendations', recommendationRoutes);
  app.use('/api/dashboard', dashboardRoutes);

  // Serve built React frontend when client/dist exists
  const distDir = path.join(config.rootDir, 'client/dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((err, req, res, _next) => {
    console.error('[Server Error]:', err);
    res.status(err.status || 500).json({
      error: err.message || 'An unexpected server error occurred.'
    });
  });

  return app;
}

if (process.argv[1] && process.argv[1].endsWith('index.js')) {
  const app = createApp({ seed: true });
  app.listen(config.port, () => {
    console.log(
      `StudyBuddy server listening on http://localhost:${config.port} [AI Mode: ${
        config.isMockAiMode ? 'Mock AI Mode (no ANTHROPIC_API_KEY)' : `Claude (${config.claudeModel})`
      }]`
    );
  });
}

