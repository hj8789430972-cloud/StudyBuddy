import rateLimit from 'express-rate-limit';
import { config } from '../config.js';

export const aiRateLimiter = rateLimit({
  windowMs: config.aiRateLimitWindowMs,
  max: config.aiRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user ? `user:${req.user.id}` : req.ip),
  message: {
    error: 'Too many AI requests in a short period. Please wait a moment before trying again.',
    retryAfterSeconds: Math.ceil(config.aiRateLimitWindowMs / 1000)
  }
});

export const authRateLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many authentication attempts. Please wait a minute and try again.'
  }
});

