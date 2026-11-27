import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(rootDir, '.env') });

const apiKey = (process.env.ANTHROPIC_API_KEY || '').trim();

export const config = {
  rootDir,
  port: Number(process.env.PORT || 3001),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'studybuddy-dev-secret-change-in-production-min-32-chars',
  dbPath: path.resolve(rootDir, process.env.DB_PATH || './server/data/studybuddy.sqlite'),
  anthropicApiKey: apiKey,
  claudeModel: process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514',
  isMockAiMode: !apiKey,
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  aiRateLimitWindowMs: Number(process.env.AI_RATE_LIMIT_WINDOW_MS || 60_000),
  aiRateLimitMax: Number(process.env.AI_RATE_LIMIT_MAX || 25)
};

