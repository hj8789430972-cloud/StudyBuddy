import { getDb } from '../db/database.js';

export const DEFAULT_BKT_PARAMS = {
  pInit: 0.25,     // P(L0): initial probability of mastery
  pTransit: 0.18,  // P(T): probability of transitioning from unmastered to mastered after an opportunity
  pGuess: 0.20,    // P(G): probability of guessing correctly while unmastered
  pSlip: 0.10      // P(S): probability of slipping on a mastered skill
};

/**
 * Bayesian Knowledge Tracing (BKT) posterior mastery update for a single attempt.
 * Based on Corbett & Anderson (1994).
 */
export function updateBktMastery(priorMastery, isCorrect, params = DEFAULT_BKT_PARAMS) {
  const { pTransit, pGuess, pSlip } = params;
  const pL = Math.min(0.999, Math.max(0.001, priorMastery));

  let posteriorGivenObs;
  if (isCorrect) {
    const num = pL * (1 - pSlip);
    const den = num + (1 - pL) * pGuess;
    posteriorGivenObs = den > 0 ? num / den : pL;
  } else {
    const num = pL * pSlip;
    const den = num + (1 - pL) * (1 - pGuess);
    posteriorGivenObs = den > 0 ? num / den : pL;
  }

  const nextMastery = posteriorGivenObs + (1 - posteriorGivenObs) * pTransit;
  return Number(Math.min(0.995, Math.max(0.01, nextMastery)).toFixed(4));
}

/**
 * Baseline estimator: recency-weighted accuracy over recent attempts on a topic.
 */
export function computeWeightedAccuracy(priorWeightedAcc, attemptsCount, isCorrect, decay = 0.7) {
  if (attemptsCount <= 0) {
    return isCorrect ? 1.0 : 0.0;
  }
  const updated = decay * priorWeightedAcc + (1 - decay) * (isCorrect ? 1 : 0);
  return Number(Math.min(1.0, Math.max(0.0, updated)).toFixed(4));
}

/**
 * Update both baseline accuracy and BKT mastery in SQLite for a user+topic attempt.
 */
export function recordTopicAttempt({ userId, topic, subject = 'General', isCorrect }) {
  const db = getDb();
  const normalizedTopic = String(topic || 'General').trim() || 'General';
  const now = new Date().toISOString();

  const existing = db.prepare(
    'SELECT * FROM topic_mastery WHERE user_id = ? AND topic = ?'
  ).get(userId, normalizedTopic);

  if (!existing) {
    const params = { ...DEFAULT_BKT_PARAMS };
    const bktMastery = updateBktMastery(params.pInit, isCorrect, params);
    const baselineAcc = isCorrect ? 1.0 : 0.0;

    db.prepare(`
      INSERT INTO topic_mastery (
        user_id, topic, subject, baseline_accuracy, bkt_mastery,
        bkt_params_json, attempts_count, correct_count, questions_asked_count, last_practiced_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 0, ?)
    `).run(
      userId,
      normalizedTopic,
      subject,
      baselineAcc,
      bktMastery,
      JSON.stringify(params),
      isCorrect ? 1 : 0,
      now
    );

    return {
      topic: normalizedTopic,
      subject,
      baselineAccuracy: baselineAcc,
      bktMastery,
      attemptsCount: 1,
      correctCount: isCorrect ? 1 : 0
    };
  }

  const params = JSON.parse(existing.bkt_params_json || JSON.stringify(DEFAULT_BKT_PARAMS));
  const nextBkt = updateBktMastery(existing.bkt_mastery, isCorrect, params);
  const nextBaseline = computeWeightedAccuracy(existing.baseline_accuracy, existing.attempts_count, isCorrect);
  const nextAttempts = existing.attempts_count + 1;
  const nextCorrect = existing.correct_count + (isCorrect ? 1 : 0);

  db.prepare(`
    UPDATE topic_mastery
    SET subject = ?,
        baseline_accuracy = ?,
        bkt_mastery = ?,
        attempts_count = ?,
        correct_count = ?,
        last_practiced_at = ?
    WHERE id = ?
  `).run(
    subject !== 'General' ? subject : existing.subject,
    nextBaseline,
    nextBkt,
    nextAttempts,
    nextCorrect,
    now,
    existing.id
  );

  return {
    topic: normalizedTopic,
    subject: subject !== 'General' ? subject : existing.subject,
    baselineAccuracy: nextBaseline,
    bktMastery: nextBkt,
    attemptsCount: nextAttempts,
    correctCount: nextCorrect
  };
}

/**
 * Track when a student asks a question about a topic in Q&A chat.
 */
export function recordTopicQuestionAsked({ userId, topic, subject = 'General' }) {
  const db = getDb();
  const normalizedTopic = String(topic || '').trim();
  if (!normalizedTopic || normalizedTopic === 'General') return;

  const existing = db.prepare(
    'SELECT * FROM topic_mastery WHERE user_id = ? AND topic = ?'
  ).get(userId, normalizedTopic);

  if (!existing) {
    db.prepare(`
      INSERT INTO topic_mastery (
        user_id, topic, subject, baseline_accuracy, bkt_mastery,
        bkt_params_json, attempts_count, correct_count, questions_asked_count, last_practiced_at
      ) VALUES (?, ?, ?, 0.45, ?, ?, 0, 0, 1, ?)
    `).run(
      userId,
      normalizedTopic,
      subject,
      DEFAULT_BKT_PARAMS.pInit,
      JSON.stringify(DEFAULT_BKT_PARAMS),
      new Date().toISOString()
    );
  } else {
    db.prepare(
      'UPDATE topic_mastery SET questions_asked_count = questions_asked_count + 1 WHERE id = ?'
    ).run(existing.id);
  }
}

/**
 * Classify topics into weak areas, in-progress areas, and strong/mastered areas.
 */
export function getMasterySummary(userId) {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM topic_mastery
    WHERE user_id = ?
    ORDER BY bkt_mastery ASC, attempts_count DESC
  `).all(userId);

  const topics = rows.map((r) => ({
    topic: r.topic,
    subject: r.subject,
    baselineAccuracy: r.baseline_accuracy,
    bktMastery: r.bkt_mastery,
    attemptsCount: r.attempts_count,
    correctCount: r.correct_count,
    rawAccuracy: r.attempts_count > 0 ? Number((r.correct_count / r.attempts_count).toFixed(4)) : null,
    questionsAskedCount: r.questions_asked_count,
    lastPracticedAt: r.last_practiced_at,
    status: r.bkt_mastery >= 0.8 ? 'strong' : r.bkt_mastery >= 0.55 ? 'developing' : 'weak'
  }));

  return {
    topics,
    weakAreas: topics.filter((t) => t.status === 'weak'),
    developingAreas: topics.filter((t) => t.status === 'developing'),
    strongAreas: topics.filter((t) => t.status === 'strong').sort((a, b) => b.bktMastery - a.bktMastery)
  };
}

