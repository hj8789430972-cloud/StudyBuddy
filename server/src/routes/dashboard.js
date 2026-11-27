import express from 'express';
import { config } from '../config.js';
import { getDb } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { getMasterySummary } from '../services/knowledgeTracing.js';
import { getSpacedRepetitionQueue } from '../services/spacedRepetition.js';

const router = express.Router();

function computeStudyStreak(activityDates) {
  if (!activityDates.length) return 0;
  const uniqueDays = Array.from(
    new Set(activityDates.map((iso) => new Date(iso).toISOString().slice(0, 10)))
  ).sort((a, b) => (a > b ? -1 : 1));

  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  if (uniqueDays[0] !== today && uniqueDays[0] !== yesterday) {
    return 0;
  }

  let streak = 1;
  for (let i = 1; i < uniqueDays.length; i++) {
    const prev = new Date(uniqueDays[i - 1]);
    const curr = new Date(uniqueDays[i]);
    const diffDays = Math.round((prev - curr) / 86_400_000);
    if (diffDays === 1) {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
}

router.get('/', requireAuth, (req, res) => {
  const db = getDb();

  const attempts = db.prepare(`
    SELECT qa.id, qa.quiz_id, qa.score_percent, qa.correct_count, qa.total_questions, qa.is_synthetic, qa.completed_at,
           q.title, q.topic, q.subject
    FROM quiz_attempts qa
    JOIN quizzes q ON q.id = qa.quiz_id
    WHERE qa.user_id = ?
    ORDER BY qa.completed_at ASC
  `).all(req.user.id);

  const activities = db.prepare(`
    SELECT * FROM activity_logs
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT 12
  `).all(req.user.id);

  const allDates = db
    .prepare('SELECT created_at FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(req.user.id)
    .map((r) => r.created_at);

  const mastery = getMasterySummary(req.user.id);
  const reviewQueue = getSpacedRepetitionQueue(req.user.id);

  const quizzesTaken = attempts.length;
  const avgScore =
    quizzesTaken > 0
      ? Number((attempts.reduce((s, a) => s + a.score_percent, 0) / quizzesTaken).toFixed(1))
      : 0;
  const topicsMastered = mastery.strongAreas.length;
  const streakDays = computeStudyStreak(allDates);

  const performanceTrend = attempts.slice(-10).map((a) => ({
    attemptId: a.id,
    label: a.title.length > 18 ? `${a.title.slice(0, 18)}…` : a.title,
    topic: a.topic,
    score: a.score_percent,
    date: a.completed_at.slice(0, 10),
    isSyntheticDemo: Boolean(a.is_synthetic)
  }));

  const latestChat = db
    .prepare('SELECT id, title, topic, subject, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1')
    .get(req.user.id);

  const nextDueReview = reviewQueue.find((r) => r.isDue && r.status !== 'completed') || reviewQueue[0] || null;

  const continueCard = latestChat
    ? {
        kind: 'chat',
        title: latestChat.title,
        subtitle: `${latestChat.subject} · ${latestChat.topic}`,
        actionLabel: 'Resume Q&A Session',
        targetPath: `/chat?c=${latestChat.id}`,
        updatedAt: latestChat.updated_at
      }
    : nextDueReview
      ? {
          kind: 'review',
          title: `Review ${nextDueReview.topic}`,
          subtitle: `${nextDueReview.subject} · Due for spaced repetition`,
          actionLabel: 'Start Practice Quiz',
          targetPath: `/quiz?topic=${encodeURIComponent(nextDueReview.topic)}&subject=${encodeURIComponent(nextDueReview.subject)}`,
          updatedAt: nextDueReview.nextReviewAt
        }
      : {
          kind: 'start',
          title: 'Ask your first study question',
          subtitle: 'Upload notes or chat with StudyBuddy to start tracking mastery',
          actionLabel: 'Open Q&A Chat',
          targetPath: '/chat',
          updatedAt: new Date().toISOString()
        };

  res.json({
    stats: {
      streakDays,
      quizzesTaken,
      avgScore,
      topicsMastered,
      totalTopicsTracked: mastery.topics.length,
      dueReviewsCount: reviewQueue.filter((r) => r.isDue && r.status !== 'completed').length
    },
    performanceTrend,
    recentActivity: activities.map((a) => ({
      ...a,
      metadata: JSON.parse(a.metadata_json || '{}')
    })),
    continueCard,
    topWeakTopic: mastery.weakAreas[0] || null,
    nextDueReview,
    aiMode: config.isMockAiMode ? 'mock' : 'claude'
  });
});

export default router;

