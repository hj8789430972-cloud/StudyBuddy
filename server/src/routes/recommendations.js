import express from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimiter } from '../middleware/rateLimit.js';
import { getMasterySummary } from '../services/knowledgeTracing.js';
import { getSpacedRepetitionQueue, markReviewCompleted } from '../services/spacedRepetition.js';
import { buildPersonalizedStudyPlan, buildPersonalizedStudyPlanWithAi } from '../services/studyPlan.js';

const router = express.Router();

const planRequestSchema = z.object({
  cadence: z.enum(['daily', 'weekly']).default('weekly')
});

const completeReviewSchema = z.object({
  confidenceScore: z.number().min(0).max(1).default(0.85)
});

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const mastery = getMasterySummary(req.user.id);
  const reviewQueue = getSpacedRepetitionQueue(req.user.id);

  let latestPlanRow = db
    .prepare('SELECT * FROM study_plans WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(req.user.id);

  let latestPlan = latestPlanRow ? JSON.parse(latestPlanRow.plan_json) : null;
  if (!latestPlan) {
    latestPlan = buildPersonalizedStudyPlan(req.user.id, 'weekly');
  }

  res.json({
    weakAreas: mastery.weakAreas,
    developingAreas: mastery.developingAreas,
    strongAreas: mastery.strongAreas,
    allTopics: mastery.topics,
    spacedRepetitionQueue: reviewQueue,
    dueCount: reviewQueue.filter((item) => item.isDue && item.status !== 'completed').length,
    studyPlan: latestPlan
  });
});

router.post('/study-plan', requireAuth, aiRateLimiter, async (req, res) => {
  const parsed = planRequestSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid cadence. Choose daily or weekly.' });
  }
  const plan = await buildPersonalizedStudyPlanWithAi(req.user.id, parsed.data.cadence);
  res.json({ studyPlan: plan });
});

router.post('/reviews/:scheduleId/complete', requireAuth, (req, res) => {
  const scheduleId = Number(req.params.scheduleId);
  const parsed = completeReviewSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid confidence score.' });
  }

  const updated = markReviewCompleted({
    userId: req.user.id,
    scheduleId,
    confidenceScore: parsed.data.confidenceScore
  });

  if (!updated) {
    return res.status(404).json({ error: 'Review schedule item not found.' });
  }

  const db = getDb();
  db.prepare(`
    INSERT INTO activity_logs (user_id, activity_type, title, topic, target_path, metadata_json, created_at)
    VALUES (?, 'review', ?, ?, '/study-plan', ?, ?)
  `).run(
    req.user.id,
    `Completed spaced review for "${updated.topic}"`,
    updated.topic,
    JSON.stringify({ scheduleId, nextReviewAt: updated.nextReviewAt }),
    new Date().toISOString()
  );

  res.json({ review: updated });
});

export default router;

