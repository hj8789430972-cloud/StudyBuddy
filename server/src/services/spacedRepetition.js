import { getDb } from '../db/database.js';

/**
 * Compute next spaced repetition schedule using:
 * - quiz score / quality (0..1)
 * - previous repetitions and lapses
 * - estimated BKT topic mastery (0..1)
 * - time since last review
 *
 * Low mastery or repeated mistakes pull the next review closer (as short as 4-12 hours).
 */
export function computeNextReview({
  scoreRatio,
  bktMastery = 0.5,
  previousIntervalDays = 1,
  easeFactor = 2.5,
  repetitions = 0,
  lapses = 0,
  now = new Date()
}) {
  // Convert scoreRatio (0..1) into SM-2 quality scale (0..5)
  const quality = Math.round(Math.min(1, Math.max(0, scoreRatio)) * 5);

  let nextEase = easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  nextEase = Number(Math.max(1.3, Math.min(2.8, nextEase)).toFixed(2));

  let nextIntervalDays;
  let nextRepetitions;
  let nextLapses = lapses;

  if (quality < 3) {
    // Failed or weak performance: reset repetitions, increment lapses, schedule early review
    nextRepetitions = 0;
    nextLapses += 1;
    // Earlier review when BKT mastery is low or lapses accumulate
    nextIntervalDays = bktMastery < 0.4 || nextLapses >= 2 ? 0.5 : 1.0;
  } else {
    nextRepetitions = repetitions + 1;
    if (nextRepetitions === 1) {
      nextIntervalDays = 1;
    } else if (nextRepetitions === 2) {
      nextIntervalDays = 3;
    } else {
      nextIntervalDays = previousIntervalDays * nextEase;
    }
    // Scale interval by BKT mastery confidence (0.6x to 1.25x)
    const masteryFactor = 0.6 + 0.65 * Math.min(1, Math.max(0, bktMastery));
    nextIntervalDays = Number(Math.max(1, Math.min(45, nextIntervalDays * masteryFactor)).toFixed(2));
  }

  const nextReviewDate = new Date(now.getTime() + nextIntervalDays * 24 * 60 * 60 * 1000);
  return {
    intervalDays: nextIntervalDays,
    easeFactor: nextEase,
    repetitions: nextRepetitions,
    lapses: nextLapses,
    nextReviewAt: nextReviewDate.toISOString(),
    status: nextIntervalDays <= 1 ? 'due' : 'scheduled'
  };
}

/**
 * Update or insert the spaced repetition record for a user+topic after a quiz or review session.
 */
export function updateReviewSchedule({ userId, topic, subject = 'General', scoreRatio, bktMastery = 0.5 }) {
  const db = getDb();
  const normalizedTopic = String(topic || 'General').trim() || 'General';
  const now = new Date();
  const nowIso = now.toISOString();

  const existing = db.prepare(
    'SELECT * FROM review_schedules WHERE user_id = ? AND topic = ?'
  ).get(userId, normalizedTopic);

  const computed = computeNextReview({
    scoreRatio,
    bktMastery,
    previousIntervalDays: existing?.interval_days || 1,
    easeFactor: existing?.ease_factor || 2.5,
    repetitions: existing?.repetitions || 0,
    lapses: existing?.lapses || 0,
    now
  });

  if (!existing) {
    db.prepare(`
      INSERT INTO review_schedules (
        user_id, topic, subject, interval_days, ease_factor, repetitions, lapses,
        last_reviewed_at, next_review_at, status, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    `).run(
      userId,
      normalizedTopic,
      subject,
      computed.intervalDays,
      computed.easeFactor,
      computed.repetitions,
      computed.lapses,
      nowIso,
      computed.nextReviewAt,
      computed.status
    );
  } else {
    db.prepare(`
      UPDATE review_schedules
      SET subject = ?,
          interval_days = ?,
          ease_factor = ?,
          repetitions = ?,
          lapses = ?,
          last_reviewed_at = ?,
          next_review_at = ?,
          status = ?,
          completed_at = NULL
      WHERE id = ?
    `).run(
      subject !== 'General' ? subject : existing.subject,
      computed.intervalDays,
      computed.easeFactor,
      computed.repetitions,
      computed.lapses,
      nowIso,
      computed.nextReviewAt,
      computed.status,
      existing.id
    );
  }

  return computed;
}

/**
 * Rank topics for spaced repetition review using urgency score:
 * urgency = (1 - bktMastery) * 0.45 + overdueWeight * 0.35 + lapsePenalty * 0.20
 */
export function getSpacedRepetitionQueue(userId) {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      rs.*,
      COALESCE(tm.bkt_mastery, 0.35) AS bkt_mastery,
      COALESCE(tm.attempts_count, 0) AS attempts_count,
      COALESCE(tm.correct_count, 0) AS correct_count,
      COALESCE(tm.baseline_accuracy, 0.5) AS baseline_accuracy
    FROM review_schedules rs
    LEFT JOIN topic_mastery tm
      ON tm.user_id = rs.user_id AND tm.topic = rs.topic
    WHERE rs.user_id = ?
  `).all(userId);

  const nowMs = Date.now();

  const items = rows.map((r) => {
    const nextMs = new Date(r.next_review_at).getTime();
    const hoursUntilDue = (nextMs - nowMs) / (1000 * 60 * 60);
    const isDue = hoursUntilDue <= 0 || r.status === 'due';
    const overdueDays = Math.max(0, -hoursUntilDue / 24);
    const daysSinceLast = r.last_reviewed_at
      ? Math.max(0, (nowMs - new Date(r.last_reviewed_at).getTime()) / (1000 * 60 * 60 * 24))
      : 3;

    const masteryDeficit = 1 - r.bkt_mastery;
    const overdueScore = Math.min(1, (overdueDays + daysSinceLast * 0.15) / 5);
    const lapseScore = Math.min(1, r.lapses / 3);
    const priorityScore = Number((0.45 * masteryDeficit + 0.35 * overdueScore + 0.20 * lapseScore).toFixed(3));

    return {
      id: r.id,
      topic: r.topic,
      subject: r.subject,
      intervalDays: r.interval_days,
      easeFactor: r.ease_factor,
      repetitions: r.repetitions,
      lapses: r.lapses,
      lastReviewedAt: r.last_reviewed_at,
      nextReviewAt: r.next_review_at,
      status: r.status === 'completed' ? 'completed' : isDue ? 'due' : 'scheduled',
      completedAt: r.completed_at,
      bktMastery: r.bkt_mastery,
      attemptsCount: r.attempts_count,
      correctCount: r.correct_count,
      isDue,
      priorityScore,
      reason:
        r.bkt_mastery < 0.5
          ? 'Low BKT mastery — early reinforcement recommended'
          : r.lapses > 0
            ? `${r.lapses} recent mistake cycle(s) — high retention risk`
            : isDue
              ? 'Scheduled review interval reached'
              : 'On track — upcoming maintenance review'
    };
  });

  items.sort((a, b) => {
    if (a.status === 'completed' && b.status !== 'completed') return 1;
    if (a.status !== 'completed' && b.status === 'completed') return -1;
    if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
    return b.priorityScore - a.priorityScore;
  });

  return items;
}

export function markReviewCompleted({ userId, scheduleId, confidenceScore = 0.85 }) {
  const db = getDb();
  const row = db.prepare(`
    SELECT rs.*, COALESCE(tm.bkt_mastery, 0.5) AS bkt_mastery
    FROM review_schedules rs
    LEFT JOIN topic_mastery tm ON tm.user_id = rs.user_id AND tm.topic = rs.topic
    WHERE rs.id = ? AND rs.user_id = ?
  `).get(scheduleId, userId);

  if (!row) return null;

  const now = new Date();
  const nowIso = now.toISOString();
  const computed = computeNextReview({
    scoreRatio: confidenceScore,
    bktMastery: row.bkt_mastery,
    previousIntervalDays: row.interval_days,
    easeFactor: row.ease_factor,
    repetitions: row.repetitions,
    lapses: row.lapses,
    now
  });

  db.prepare(`
    UPDATE review_schedules
    SET interval_days = ?,
        ease_factor = ?,
        repetitions = ?,
        lapses = ?,
        last_reviewed_at = ?,
        next_review_at = ?,
        status = 'completed',
        completed_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    computed.intervalDays,
    computed.easeFactor,
    computed.repetitions,
    computed.lapses,
    nowIso,
    computed.nextReviewAt,
    nowIso,
    scheduleId,
    userId
  );

  return {
    id: scheduleId,
    topic: row.topic,
    nextReviewAt: computed.nextReviewAt,
    intervalDays: computed.intervalDays,
    status: 'completed',
    completedAt: nowIso
  };
}

