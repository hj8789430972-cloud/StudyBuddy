import express from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { hashPassword, verifyPassword, signToken, requireAuth } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { ensureSeedData } from '../db/seed.js';

const router = express.Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Please enter a valid email address').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128)
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required')
});

const settingsSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  preferred_level: z.enum(['simple', 'standard', 'advanced']).optional(),
  theme: z.enum(['light', 'dark']).optional(),
  daily_goal_minutes: z.number().int().min(10).max(240).optional()
});

function sanitizeUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    preferred_level: row.preferred_level,
    theme: row.theme,
    daily_goal_minutes: row.daily_goal_minutes,
    is_demo: Boolean(row.is_demo),
    created_at: row.created_at
  };
}

router.post('/register', authRateLimiter, validateBody(registerSchema), (req, res) => {
  const { name, email, password } = req.validatedBody;
  const db = getDb();

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const now = new Date().toISOString();
  const result = db.prepare(`
    INSERT INTO users (name, email, password_hash, preferred_level, theme, daily_goal_minutes, is_demo, created_at)
    VALUES (?, ?, ?, 'standard', 'light', 30, 0, ?)
  `).run(name, email, hashPassword(password), now);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
  const token = signToken(user);

  res.status(201).json({
    token,
    user: sanitizeUser(user)
  });
});

router.post('/login', authRateLimiter, validateBody(loginSchema), (req, res) => {
  const { email, password } = req.validatedBody;
  const db = getDb();

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const token = signToken(user);
  res.json({
    token,
    user: sanitizeUser(user)
  });
});

router.post('/demo', authRateLimiter, (req, res) => {
  const demoUserId = ensureSeedData();
  const db = getDb();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(demoUserId);
  const token = signToken(user);

  res.json({
    token,
    user: sanitizeUser(user)
  });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

router.patch('/settings', requireAuth, validateBody(settingsSchema), (req, res) => {
  const updates = req.validatedBody;
  const db = getDb();
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

  const nextName = updates.name ?? current.name;
  const nextLevel = updates.preferred_level ?? current.preferred_level;
  const nextTheme = updates.theme ?? current.theme;
  const nextGoal = updates.daily_goal_minutes ?? current.daily_goal_minutes;

  db.prepare(`
    UPDATE users
    SET name = ?, preferred_level = ?, theme = ?, daily_goal_minutes = ?
    WHERE id = ?
  `).run(nextName, nextLevel, nextTheme, nextGoal, req.user.id);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: sanitizeUser(updated) });
});

export default router;

