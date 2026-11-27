import { config } from '../config.js';
import { getDb } from '../db/database.js';
import { getMasterySummary } from './knowledgeTracing.js';
import { getSpacedRepetitionQueue } from './spacedRepetition.js';
import { generateStudyCoachSummary } from './claude.js';

/**
 * Build a personalized daily or weekly study plan combining:
 * - BKT topic mastery estimates (weakest skills first)
 * - Spaced repetition due queue
 * - Topics frequently asked about in Q&A chat
 */
export function buildPersonalizedStudyPlan(userId, cadence = 'weekly') {
  const db = getDb();
  const user = db.prepare('SELECT daily_goal_minutes, preferred_level FROM users WHERE id = ?').get(userId);
  const dailyMinutes = user?.daily_goal_minutes || 30;
  const mastery = getMasterySummary(userId);
  const reviewQueue = getSpacedRepetitionQueue(userId);

  const slotsCount = cadence === 'daily' ? 3 : 7;
  const dayNames =
    cadence === 'daily'
      ? ['Morning Focus', 'Afternoon Practice', 'Evening Quick Recall']
      : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  // Rank candidate topics by priority: due spaced-rep + low BKT mastery + high chat curiosity
  const candidates = [];
  const seen = new Set();

  for (const item of reviewQueue) {
    if (!seen.has(item.topic)) {
      seen.add(item.topic);
      candidates.push({
        topic: item.topic,
        subject: item.subject,
        bktMastery: item.bktMastery,
        isDue: item.isDue,
        reason: item.reason,
        priority: item.priorityScore + (item.isDue ? 0.35 : 0)
      });
    }
  }

  for (const t of mastery.topics) {
    if (!seen.has(t.topic)) {
      seen.add(t.topic);
      const chatBoost = Math.min(0.25, t.questionsAskedCount * 0.05);
      candidates.push({
        topic: t.topic,
        subject: t.subject,
        bktMastery: t.bktMastery,
        isDue: t.bktMastery < 0.6,
        reason:
          t.bktMastery < 0.55
            ? `Weak area (${Math.round(t.bktMastery * 100)}% BKT mastery)`
            : t.questionsAskedCount > 0
              ? `Asked ${t.questionsAskedCount} Q&A question(s) — reinforce with practice`
              : 'Maintain mastery with spaced practice',
        priority: Number((1 - t.bktMastery + chatBoost).toFixed(3))
      });
    }
  }

  // Fallback topics if brand-new user has zero history
  if (!candidates.length) {
    candidates.push(
      {
        topic: 'Calculus: Chain Rule & Derivatives',
        subject: 'Mathematics',
        bktMastery: 0.25,
        isDue: true,
        reason: 'Starter foundation topic',
        priority: 0.9
      },
      {
        topic: 'Algorithms & Complexity',
        subject: 'Computer Science',
        bktMastery: 0.25,
        isDue: true,
        reason: 'Starter foundation topic',
        priority: 0.8
      },
      {
        topic: 'Reading Comprehension & Inference',
        subject: 'English & Critical Reading',
        bktMastery: 0.25,
        isDue: true,
        reason: 'Starter foundation topic',
        priority: 0.7
      }
    );
  }

  candidates.sort((a, b) => b.priority - a.priority);

  const sessions = [];
  for (let i = 0; i < slotsCount; i++) {
    const pick = candidates[i % candidates.length];
    const estMinutes =
      cadence === 'daily'
        ? Math.max(10, Math.round(dailyMinutes / 3))
        : Math.max(15, Math.min(60, pick.bktMastery < 0.55 ? dailyMinutes + 10 : dailyMinutes));

    const activityMode =
      pick.bktMastery < 0.5
        ? 'Concept Review + 5-Question Diagnostic Quiz'
        : pick.isDue
          ? 'Spaced Repetition Recall Quiz (5 questions)'
          : 'Mixed Challenge & Application Practice';

    sessions.push({
      slot: dayNames[i],
      topic: pick.topic,
      subject: pick.subject,
      estimatedMinutes: estMinutes,
      bktMasteryPercent: Math.round(pick.bktMastery * 100),
      recommendedAction: activityMode,
      practiceQuizConfig: {
        topic: pick.topic,
        subject: pick.subject,
        difficulty: pick.bktMastery < 0.5 ? 'easy' : pick.bktMastery < 0.8 ? 'medium' : 'hard',
        count: 5
      },
      reason: pick.reason
    });
  }

  const totalEstimatedMinutes = sessions.reduce((acc, s) => acc + s.estimatedMinutes, 0);
  const plan = {
    cadence,
    generatedAt: new Date().toISOString(),
    totalEstimatedMinutes,
    aiMode: config.isMockAiMode ? 'mock' : 'claude',
    focusSummary:
      mastery.weakAreas.length > 0
        ? `Prioritizing ${mastery.weakAreas.slice(0, 2).map((w) => w.topic).join(' and ')} based on BKT mastery and due spaced-repetition intervals.`
        : 'Balanced reinforcement across your active subjects and upcoming spaced-repetition checkpoints.',
    sessions
  };

  db.prepare(
    'INSERT INTO study_plans (user_id, cadence, plan_json, ai_mode, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, cadence, JSON.stringify(plan), plan.aiMode, plan.generatedAt);

  return plan;
}

export async function buildPersonalizedStudyPlanWithAi(userId, cadence = 'weekly') {
  const plan = buildPersonalizedStudyPlan(userId, cadence);
  if (!config.isMockAiMode) {
    const mastery = getMasterySummary(userId);
    const coach = await generateStudyCoachSummary({
      weakAreas: mastery.weakAreas,
      strongAreas: mastery.strongAreas,
      cadence,
      sessions: plan.sessions
    });
    plan.focusSummary = coach.summary;
    plan.aiMode = coach.aiMode;
    const db = getDb();
    db.prepare(
      'UPDATE study_plans SET plan_json = ?, ai_mode = ? WHERE user_id = ? AND created_at = ?'
    ).run(JSON.stringify(plan), plan.aiMode, userId, plan.generatedAt);
  }
  return plan;
}

