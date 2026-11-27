import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimiter } from '../middleware/rateLimit.js';
import { extractDocumentText } from '../services/pdfParser.js';
import { generateQuizWithAi } from '../services/claude.js';
import { retrieveRelevantChunks } from '../services/rag.js';
import { recordTopicAttempt } from '../services/knowledgeTracing.js';
import { updateReviewSchedule } from '../services/spacedRepetition.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

const generateSchema = z.object({
  topic: z.string().trim().min(2, 'Topic is required').max(120),
  subject: z.string().trim().min(2).max(80).default('General'),
  notesText: z.string().max(50_000).optional().default(''),
  count: z.coerce.number().int().min(1).max(15).default(5),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  questionType: z.enum(['multiple_choice', 'true_false', 'short_answer', 'mixed']).default('multiple_choice')
});

const checkAnswerSchema = z.object({
  questionId: z.number().int().positive(),
  userAnswer: z.string().trim().min(1, 'Please select or type an answer').max(500)
});

const submitQuizSchema = z.object({
  durationSeconds: z.number().int().min(0).max(14_400).default(0),
  answers: z.array(
    z.object({
      questionId: z.number().int().positive(),
      userAnswer: z.string().max(500),
      responseTimeSeconds: z.number().min(0).max(3600).default(10)
    })
  ).min(1)
});

function isAnswerMatch(question, userAnswer) {
  const normUser = String(userAnswer || '').trim().toLowerCase();
  const normCorrect = String(question.correct_answer || '').trim().toLowerCase();
  if (!normUser) return false;
  if (normUser === normCorrect) return true;
  if (question.question_type === 'short_answer') {
    // Allow close keyword match for short answers
    return normUser.includes(normCorrect) || (normUser.length >= 4 && normCorrect.includes(normUser));
  }
  return false;
}

router.post('/generate', requireAuth, aiRateLimiter, upload.single('file'), async (req, res) => {
  try {
    let notesText = String(req.body?.notesText || '');
    let sourceType = notesText.trim() ? 'notes' : 'topic';

    if (req.file) {
      notesText = await extractDocumentText(req.file);
      sourceType = req.file.originalname?.toLowerCase().endsWith('.pdf') ? 'pdf' : 'notes';
    }

    const parsed = generateSchema.safeParse({
      topic: req.body?.topic,
      subject: req.body?.subject || 'General',
      notesText,
      count: req.body?.count ?? 5,
      difficulty: req.body?.difficulty || 'medium',
      questionType: req.body?.questionType || 'multiple_choice'
    });

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid quiz parameters' });
    }

    const { topic, subject, count, difficulty, questionType } = parsed.data;

    // Pull relevant RAG context if no explicit notes were pasted
    let effectiveNotes = parsed.data.notesText;
    if (!effectiveNotes.trim()) {
      const rag = retrieveRelevantChunks({ userId: req.user.id, query: `${subject} ${topic}`, topK: 3 });
      if (rag.results.length) {
        effectiveNotes = rag.results.map((r) => r.excerpt).join('\n\n');
      }
    }

    const db = getDb();

    // Pull matching KB questions for quiz generation
    const kbQuestions = db.prepare(`
      SELECT * FROM kb_questions 
      WHERE (LOWER(topic) LIKE ? OR LOWER(subject) LIKE ? OR LOWER(subtopic) LIKE ?)
      AND (question_type = ? OR ? = 'mixed')
      ORDER BY RANDOM()
      LIMIT ?
    `).all(
      '%' + topic.toLowerCase() + '%',
      '%' + subject.toLowerCase() + '%',
      '%' + topic.toLowerCase() + '%',
      questionType, questionType,
      count
    );

    const kbSamples = kbQuestions.map(q => ({
      question_type: q.question_type,
      question: q.question,
      options: JSON.parse(q.options_json || '[]'),
      correct_answer: q.correct_answer,
      explanation: q.explanation,
      subtopic: q.subtopic,
      source: q.source,
      source_reference: q.source_reference
    }));

    const { questions, aiMode, fallbackError } = await generateQuizWithAi({
      topic,
      subject,
      notesText: effectiveNotes,
      count,
      difficulty,
      questionType,
      kbSamples
    });

    if (!questions.length) {
      return res.status(502).json({ error: 'Could not generate valid quiz questions. Please try again.' });
    }

    const now = new Date().toISOString();
    const title = `${topic} (${difficulty.charAt(0).toUpperCase() + difficulty.slice(1)})`;

    const quizRes = db.prepare(`
      INSERT INTO quizzes (user_id, title, subject, topic, difficulty, question_type, source_type, source_notes_preview, ai_mode, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.user.id,
      title,
      subject,
      topic,
      difficulty,
      questionType,
      sourceType,
      effectiveNotes ? effectiveNotes.slice(0, 220) : null,
      aiMode,
      now
    );

    const quizId = Number(quizRes.lastInsertRowid);
    const insertQuestion = db.prepare(`
      INSERT INTO quiz_questions (
        quiz_id, question_index, question_type, question_text, options_json,
        correct_answer, explanation, topic, subtopic, difficulty, source, source_reference, license
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const savedQuestions = questions.map((q, idx) => {
      const matchedKb = kbSamples.find(
        (s) => s.question.trim().toLowerCase() === q.question_text.trim().toLowerCase()
      );
      const qSource = matchedKb
        ? matchedKb.source || 'StudyBuddy Educational Knowledge Base'
        : aiMode === 'claude'
          ? 'Claude API'
          : 'StudyBuddy Mock Engine';
      const qSourceRef = matchedKb
        ? matchedKb.source_reference || 'Curated KB'
        : sourceType === 'pdf'
          ? 'Student PDF Upload'
          : sourceType === 'notes'
            ? 'Student Notes'
            : 'Topic Synthesis';
      const qLicense = matchedKb ? 'CC-BY-4.0' : 'user_generated';

      const r = insertQuestion.run(
        quizId,
        idx,
        q.question_type,
        q.question_text,
        JSON.stringify(q.options || []),
        q.correct_answer,
        q.explanation,
        topic,
        q.subtopic || topic,
        difficulty,
        qSource,
        qSourceRef,
        qLicense
      );
      return {
        id: Number(r.lastInsertRowid),
        question_index: idx,
        question_type: q.question_type,
        question_text: q.question_text,
        options: q.options || [],
        subtopic: q.subtopic || topic,
        difficulty
      };
    });

    const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId);
    res.status(201).json({
      quiz,
      questions: savedQuestions,
      aiMode,
      fallbackError: fallbackError || null
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Quiz generation failed.' });
  }
});

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const quizzes = db.prepare(`
    SELECT q.*,
           (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = q.id) AS question_count,
           (SELECT COUNT(*) FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = ?) AS attempt_count,
           (SELECT qa.score_percent FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = ? ORDER BY qa.completed_at DESC LIMIT 1) AS latest_score
    FROM quizzes q
    WHERE q.user_id = ?
    ORDER BY q.created_at DESC
  `).all(req.user.id, req.user.id, req.user.id);

  res.json({ quizzes });
});

router.get('/attempts/history', requireAuth, (req, res) => {
  const db = getDb();
  const attempts = db.prepare(`
    SELECT qa.*, q.title, q.subject, q.topic, q.difficulty, q.question_type, q.ai_mode
    FROM quiz_attempts qa
    JOIN quizzes q ON q.id = qa.quiz_id
    WHERE qa.user_id = ?
    ORDER BY qa.completed_at DESC
  `).all(req.user.id);

  res.json({
    attempts: attempts.map((a) => ({
      ...a,
      is_synthetic: Boolean(a.is_synthetic)
    }))
  });
});

router.get('/attempts/:attemptId', requireAuth, (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const db = getDb();

  const attempt = db.prepare(`
    SELECT qa.*, q.title, q.subject, q.topic, q.difficulty, q.ai_mode
    FROM quiz_attempts qa
    JOIN quizzes q ON q.id = qa.quiz_id
    WHERE qa.id = ? AND qa.user_id = ?
  `).get(attemptId, req.user.id);

  if (!attempt) {
    return res.status(404).json({ error: 'Quiz attempt not found.' });
  }

  const items = db.prepare(`
    SELECT ans.user_answer, ans.is_correct, ans.response_time_seconds,
           qq.id AS question_id, qq.question_index, qq.question_type, qq.question_text,
           qq.options_json, qq.correct_answer, qq.explanation, qq.subtopic
    FROM quiz_answers ans
    JOIN quiz_questions qq ON qq.id = ans.question_id
    WHERE ans.attempt_id = ?
    ORDER BY qq.question_index ASC
  `).all(attemptId);

  res.json({
    attempt: { ...attempt, is_synthetic: Boolean(attempt.is_synthetic) },
    items: items.map((item) => ({
      ...item,
      options: JSON.parse(item.options_json || '[]'),
      is_correct: Boolean(item.is_correct)
    }))
  });
});

router.get('/:id', requireAuth, (req, res) => {
  const quizId = Number(req.params.id);
  const db = getDb();
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ? AND user_id = ?').get(quizId, req.user.id);
  if (!quiz) {
    return res.status(404).json({ error: 'Quiz not found.' });
  }

  const questions = db
    .prepare('SELECT id, question_index, question_type, question_text, options_json, subtopic, difficulty FROM quiz_questions WHERE quiz_id = ? ORDER BY question_index ASC')
    .all(quizId)
    .map((q) => ({
      ...q,
      options: JSON.parse(q.options_json || '[]')
    }));

  res.json({ quiz, questions });
});

// Instant feedback check for a single question during interactive quiz play
router.post('/:id/check', requireAuth, (req, res) => {
  const quizId = Number(req.params.id);
  const parsed = checkAnswerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid answer payload' });
  }

  const db = getDb();
  const question = db.prepare(`
    SELECT qq.*
    FROM quiz_questions qq
    JOIN quizzes q ON q.id = qq.quiz_id
    WHERE qq.id = ? AND q.id = ? AND q.user_id = ?
  `).get(parsed.data.questionId, quizId, req.user.id);

  if (!question) {
    return res.status(404).json({ error: 'Question not found.' });
  }

  const isCorrect = isAnswerMatch(question, parsed.data.userAnswer);
  res.json({
    questionId: question.id,
    isCorrect,
    correctAnswer: question.correct_answer,
    explanation: question.explanation
  });
});

// Submit completed quiz attempt -> score, BKT mastery update, Spaced Repetition schedule update
router.post('/:id/submit', requireAuth, (req, res) => {
  const quizId = Number(req.params.id);
  const parsed = submitQuizSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid submission payload' });
  }

  const db = getDb();
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ? AND user_id = ?').get(quizId, req.user.id);
  if (!quiz) {
    return res.status(404).json({ error: 'Quiz not found.' });
  }

  const questions = db
    .prepare('SELECT * FROM quiz_questions WHERE quiz_id = ? ORDER BY question_index ASC')
    .all(quizId);

  const qMap = new Map(questions.map((q) => [q.id, q]));
  const priorAttemptCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM quiz_attempts WHERE quiz_id = ? AND user_id = ?')
    .get(quizId, req.user.id).cnt;

  const now = new Date().toISOString();
  const results = [];
  let correctCount = 0;

  for (const ans of parsed.data.answers) {
    const q = qMap.get(ans.questionId);
    if (!q) continue;
    const isCorrect = isAnswerMatch(q, ans.userAnswer);
    if (isCorrect) correctCount += 1;
    results.push({
      question: q,
      userAnswer: ans.userAnswer,
      isCorrect,
      responseTimeSeconds: ans.responseTimeSeconds
    });
  }

  const totalQuestions = questions.length || results.length || 1;
  const scorePercent = Number(((correctCount / totalQuestions) * 100).toFixed(1));

  const attRes = db.prepare(`
    INSERT INTO quiz_attempts (quiz_id, user_id, score_percent, correct_count, total_questions, duration_seconds, is_synthetic, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run(quizId, req.user.id, scorePercent, correctCount, totalQuestions, parsed.data.durationSeconds, now);

  const attemptId = Number(attRes.lastInsertRowid);
  const insertAns = db.prepare(`
    INSERT INTO quiz_answers (attempt_id, question_id, user_answer, is_correct, response_time_seconds, attempt_number, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  let latestBkt = 0.5;
  for (const r of results) {
    insertAns.run(
      attemptId,
      r.question.id,
      r.userAnswer,
      r.isCorrect ? 1 : 0,
      r.responseTimeSeconds,
      priorAttemptCount + 1,
      now
    );

    const masteryUpdate = recordTopicAttempt({
      userId: req.user.id,
      topic: quiz.topic,
      subject: quiz.subject,
      isCorrect: r.isCorrect
    });
    latestBkt = masteryUpdate.bktMastery;
  }

  const reviewUpdate = updateReviewSchedule({
    userId: req.user.id,
    topic: quiz.topic,
    subject: quiz.subject,
    scoreRatio: correctCount / totalQuestions,
    bktMastery: latestBkt
  });

  db.prepare(`
    INSERT INTO activity_logs (user_id, activity_type, title, topic, target_path, metadata_json, created_at)
    VALUES (?, 'quiz', ?, ?, ?, ?, ?)
  `).run(
    req.user.id,
    `Scored ${scorePercent}% on "${quiz.title}"`,
    quiz.topic,
    `/history?attempt=${attemptId}`,
    JSON.stringify({ quizId, attemptId, scorePercent }),
    now
  );

  res.status(201).json({
    attemptId,
    quizId,
    scorePercent,
    correctCount,
    totalQuestions,
    updatedBktMastery: latestBkt,
    nextReview: reviewUpdate,
    breakdown: results.map((r) => ({
      questionId: r.question.id,
      questionText: r.question.question_text,
      questionType: r.question.question_type,
      userAnswer: r.userAnswer,
      correctAnswer: r.question.correct_answer,
      isCorrect: r.isCorrect,
      explanation: r.question.explanation
    }))
  });
});

export default router;

