import express from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { retrieveRelevantChunks } from '../services/rag.js';
import { generateChatResponse } from '../services/claude.js';
import { recordTopicQuestionAsked } from '../services/knowledgeTracing.js';

const router = express.Router();

const askSchema = z.object({
  conversationId: z.number().int().positive().nullable().optional(),
  question: z.string().trim().min(2, 'Please enter a question').max(2000),
  explanationLevel: z.enum(['simple', 'standard', 'advanced']).default('standard'),
  subject: z.string().trim().max(80).optional(),
  topic: z.string().trim().max(100).optional()
});

const quickActionSchema = z.object({
  messageId: z.number().int().positive(),
  actionType: z.enum(['explain_differently', 'example', 'summarize']),
  explanationLevel: z.enum(['simple', 'standard', 'advanced']).optional()
});

function inferTopicFromQuestion(question, citations, fallbackTopic) {
  if (fallbackTopic && fallbackTopic !== 'General') return fallbackTopic;
  if (citations && citations.length > 0) return citations[0].topic;
  const cleaned = question.replace(/[?!.]/g, '').trim().split(/\s+/).slice(0, 5).join(' ');
  return cleaned || 'General';
}

router.get('/conversations', requireAuth, (req, res) => {
  const db = getDb();
  const conversations = db.prepare(`
    SELECT c.*,
           (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
    FROM conversations c
    WHERE c.user_id = ?
    ORDER BY c.updated_at DESC
    LIMIT 30
  `).all(req.user.id);

  res.json({ conversations });
});

router.get('/conversations/:id', requireAuth, (req, res) => {
  const convId = Number(req.params.id);
  const db = getDb();
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(convId, req.user.id);
  if (!conv) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }

  const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC').all(convId);
  res.json({
    conversation: conv,
    messages: messages.map((m) => ({
      ...m,
      citations: JSON.parse(m.citations_json || '[]'),
      insufficientEvidence: Boolean(m.insufficient_evidence)
    }))
  });
});

router.delete('/conversations/:id', requireAuth, (req, res) => {
  const convId = Number(req.params.id);
  const db = getDb();
  const result = db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(convId, req.user.id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  res.json({ deleted: true });
});

router.post('/ask', requireAuth, aiRateLimiter, validateBody(askSchema), async (req, res) => {
  const { conversationId, question, explanationLevel, subject, topic } = req.validatedBody;
  const db = getDb();
  const now = new Date().toISOString();

  let conv;
  if (conversationId) {
    conv = db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(conversationId, req.user.id);
    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }
  }

  // Retrieve relevant passages from uploaded notes + curated KB
  const retrieval = retrieveRelevantChunks({
    userId: req.user.id,
    query: `${topic || ''} ${question}`,
    topK: 4
  });

  const inferredTopic = inferTopicFromQuestion(question, retrieval.results, topic);
  const inferredSubject = subject || retrieval.results[0]?.subject || conv?.subject || 'General';

  if (!conv) {
    const title = question.length > 52 ? `${question.slice(0, 52)}...` : question;
    const insertConv = db.prepare(`
      INSERT INTO conversations (user_id, title, subject, topic, explanation_level, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(req.user.id, title, inferredSubject, inferredTopic, explanationLevel, now, now);
    conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(insertConv.lastInsertRowid));
  } else {
    db.prepare('UPDATE conversations SET explanation_level = ?, updated_at = ? WHERE id = ?').run(
      explanationLevel,
      now,
      conv.id
    );
  }

  const history = db
    .prepare('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id ASC')
    .all(conv.id);

  // Store user message
  const userMsgRes = db.prepare(`
    INSERT INTO messages (conversation_id, role, content, explanation_level, citations_json, insufficient_evidence, ai_mode, action_type, created_at)
    VALUES (?, 'user', ?, ?, '[]', 0, 'mock', 'ask', ?)
  `).run(conv.id, question, explanationLevel, now);

  // Generate AI answer
  const aiResp = await generateChatResponse({
    question,
    level: explanationLevel,
    history,
    citations: retrieval.results,
    insufficientEvidence: retrieval.insufficientEvidence,
    actionType: 'ask'
  });

  const assistantNow = new Date().toISOString();
  const assistantMsgRes = db.prepare(`
    INSERT INTO messages (conversation_id, role, content, explanation_level, citations_json, insufficient_evidence, ai_mode, action_type, created_at)
    VALUES (?, 'assistant', ?, ?, ?, ?, ?, 'ask', ?)
  `).run(
    conv.id,
    aiResp.content,
    explanationLevel,
    JSON.stringify(retrieval.results),
    retrieval.insufficientEvidence ? 1 : 0,
    aiResp.aiMode,
    assistantNow
  );

  // Track topic curiosity for recommendations & activity feed
  recordTopicQuestionAsked({
    userId: req.user.id,
    topic: inferredTopic,
    subject: inferredSubject
  });

  db.prepare(`
    INSERT INTO activity_logs (user_id, activity_type, title, topic, target_path, metadata_json, created_at)
    VALUES (?, 'chat', ?, ?, ?, ?, ?)
  `).run(
    req.user.id,
    `Asked: "${question.slice(0, 60)}${question.length > 60 ? '...' : ''}"`,
    inferredTopic,
    `/chat?c=${conv.id}`,
    JSON.stringify({ conversationId: conv.id, aiMode: aiResp.aiMode }),
    assistantNow
  );

  const userMessage = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(userMsgRes.lastInsertRowid));
  const assistantMessage = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(assistantMsgRes.lastInsertRowid));

  res.json({
    conversation: { ...conv, updated_at: assistantNow },
    userMessage: { ...userMessage, citations: [], insufficientEvidence: false },
    assistantMessage: {
      ...assistantMessage,
      citations: retrieval.results,
      insufficientEvidence: retrieval.insufficientEvidence
    },
    retrievalMeta: {
      maxScore: retrieval.maxScore,
      insufficientEvidence: retrieval.insufficientEvidence
    }
  });
});

router.post('/quick-action', requireAuth, aiRateLimiter, validateBody(quickActionSchema), async (req, res) => {
  const { messageId, actionType, explanationLevel } = req.validatedBody;
  const db = getDb();

  const targetMsg = db.prepare(`
    SELECT m.*, c.user_id, c.topic, c.subject, c.explanation_level AS conv_level
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE m.id = ? AND c.user_id = ?
  `).get(messageId, req.user.id);

  if (!targetMsg || targetMsg.role !== 'assistant') {
    return res.status(404).json({ error: 'Assistant message not found.' });
  }

  // Find preceding user question for context
  const prevUserMsg = db.prepare(`
    SELECT content FROM messages
    WHERE conversation_id = ? AND id < ? AND role = 'user'
    ORDER BY id DESC LIMIT 1
  `).get(targetMsg.conversation_id, targetMsg.id);

  const level = explanationLevel || targetMsg.explanation_level || targetMsg.conv_level || 'standard';
  const citations = JSON.parse(targetMsg.citations_json || '[]');
  const history = db
    .prepare('SELECT role, content FROM messages WHERE conversation_id = ? AND id <= ? ORDER BY id ASC')
    .all(targetMsg.conversation_id, targetMsg.id);

  const aiResp = await generateChatResponse({
    question: prevUserMsg?.content || targetMsg.topic,
    level,
    history,
    citations,
    insufficientEvidence: Boolean(targetMsg.insufficient_evidence),
    actionType,
    previousAssistantMessage: targetMsg.content
  });

  const now = new Date().toISOString();
  const insertRes = db.prepare(`
    INSERT INTO messages (conversation_id, role, content, explanation_level, citations_json, insufficient_evidence, ai_mode, action_type, created_at)
    VALUES (?, 'assistant', ?, ?, ?, ?, ?, ?, ?)
  `).run(
    targetMsg.conversation_id,
    aiResp.content,
    level,
    JSON.stringify(citations),
    targetMsg.insufficient_evidence,
    aiResp.aiMode,
    actionType,
    now
  );

  db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, targetMsg.conversation_id);
  const newMsg = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(insertRes.lastInsertRowid));

  res.json({
    message: {
      ...newMsg,
      citations,
      insufficientEvidence: Boolean(newMsg.insufficient_evidence)
    }
  });
});

export default router;

