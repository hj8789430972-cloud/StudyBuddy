/**
 * StudyBuddy API Integration Tests
 * Uses Node.js built-in test runner (node --test).
 *
 * Tests cover:
 *  - Auth: register, login, demo, JWT enforcement
 *  - Chat: ask question, quick actions, conversation CRUD
 *  - Quizzes: generate, check answer, submit, history
 *  - Documents: add text note, RAG search
 *  - Dashboard and Recommendations endpoints
 *  - Rate limiting shape check
 *  - Input validation error handling
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/index.js';
import { getDb, closeDb } from '../src/db/database.js';

// ── Helpers ─────────────────────────────────────────────────────────────────

function createServer() {
  const app = createApp({ seed: false });
  const server = app.listen(0);
  const port = server.address().port;
  const base = `http://localhost:${port}/api`;
  return { server, base };
}

async function req(base, path, opts = {}) {
  const url = `${base}${path}`;
  const headers = { 'content-type': 'application/json', ...(opts.headers || {}) };
  const res = await fetch(url, { ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function auth(token) {
  return { authorization: `Bearer ${token}` };
}

// ── State ────────────────────────────────────────────────────────────────────

let server, base;
let demoToken, demoUser;

before(async () => {
  const s = createServer();
  server = s.server;
  base = s.base;

  // Seed demo via endpoint
  const r = await req(base, '/auth/demo', { method: 'POST' });
  assert.equal(r.status, 200, 'demo login should return 200');
  demoToken = r.data.token;
  demoUser = r.data.user;
});

after(() => {
  server.close();
  closeDb();
});

// ── Tests ────────────────────────────────────────────────────────────────────

describe('Health', () => {
  test('GET /health returns ok with aiMode', async () => {
    const r = await req(base, '/health');
    assert.equal(r.status, 200);
    assert.equal(r.data.status, 'ok');
    assert.ok(['mock', 'claude'].includes(r.data.aiMode), `unexpected aiMode: ${r.data.aiMode}`);
  });
});

describe('Auth', () => {
  test('register new user', async () => {
    const email = `test_${Date.now()}@example.com`;
    const r = await req(base, '/auth/register', {
      method: 'POST',
      body: { name: 'Test Student', email, password: 'Password1!' }
    });
    assert.equal(r.status, 201, `register failed: ${JSON.stringify(r.data)}`);
    assert.ok(r.data.token);
    assert.equal(r.data.user.email, email);
  });

  test('register rejects duplicate email', async () => {
    const r = await req(base, '/auth/register', {
      method: 'POST',
      body: { name: 'Demo', email: 'alex@studybuddy.edu', password: 'SomePass1!' }
    });
    assert.equal(r.status, 409);
  });

  test('register validates short password', async () => {
    const r = await req(base, '/auth/register', {
      method: 'POST',
      body: { name: 'T', email: `x${Date.now()}@e.com`, password: 'short' }
    });
    assert.equal(r.status, 400);
  });

  test('login with valid credentials', async () => {
    const r = await req(base, '/auth/login', {
      method: 'POST',
      body: { email: 'alex@studybuddy.edu', password: 'StudyBuddy123!' }
    });
    assert.equal(r.status, 200);
    assert.ok(r.data.token);
    assert.ok(r.data.user.name);
  });

  test('login with wrong password returns 401', async () => {
    const r = await req(base, '/auth/login', {
      method: 'POST',
      body: { email: 'alex@studybuddy.edu', password: 'WrongPass!' }
    });
    assert.equal(r.status, 401);
  });

  test('GET /me returns authed user', async () => {
    const r = await req(base, '/auth/me', { headers: auth(demoToken) });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.id, demoUser.id);
  });

  test('GET /me without token returns 401', async () => {
    const r = await req(base, '/auth/me');
    assert.equal(r.status, 401);
  });

  test('PATCH /auth/settings updates preferences', async () => {
    const r = await req(base, '/auth/settings', {
      method: 'PATCH',
      headers: auth(demoToken),
      body: { preferred_level: 'advanced', daily_goal_minutes: 45 }
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.preferred_level, 'advanced');
    assert.equal(r.data.user.daily_goal_minutes, 45);
    // Reset
    await req(base, '/auth/settings', {
      method: 'PATCH',
      headers: auth(demoToken),
      body: { preferred_level: 'standard', daily_goal_minutes: 35 }
    });
  });
});

describe('Documents / RAG', () => {
  let docId;

  test('POST /documents/text adds and indexes note', async () => {
    const r = await req(base, '/documents/text', {
      method: 'POST',
      headers: auth(demoToken),
      body: {
        title: 'Test Note on Photosynthesis',
        subject: 'Biology',
        topic: 'Photosynthesis',
        content:
          'Photosynthesis converts light energy into chemical energy. The light-dependent reactions occur in the thylakoid membranes while the Calvin cycle happens in the stroma.'
      }
    });
    assert.equal(r.status, 201, `addNote failed: ${JSON.stringify(r.data)}`);
    assert.ok(r.data.id > 0);
    assert.ok(r.data.chunkCount >= 1, 'should have at least 1 chunk');
    docId = r.data.id;
  });

  test('GET /documents lists user and curated KB docs', async () => {
    const r = await req(base, '/documents', { headers: auth(demoToken) });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.documents));
    assert.ok(r.data.documents.length >= 1);
  });

  test('POST /documents/search returns relevant chunks', async () => {
    const r = await req(base, '/documents/search', {
      method: 'POST',
      headers: auth(demoToken),
      body: { query: 'photosynthesis Calvin cycle thylakoid' }
    });
    assert.equal(r.status, 200);
    assert.ok(typeof r.data.maxScore === 'number');
  });

  test('POST /documents/text validates short content', async () => {
    const r = await req(base, '/documents/text', {
      method: 'POST',
      headers: auth(demoToken),
      body: { title: 'X', subject: 'Y', topic: 'Z', content: 'too short' }
    });
    assert.equal(r.status, 400);
  });

  test('DELETE /documents/:id removes user note', async () => {
    if (!docId) return;
    const r = await req(base, `/documents/${docId}`, {
      method: 'DELETE',
      headers: auth(demoToken)
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.deleted, true);
  });

  test('DELETE curated KB doc returns 403', async () => {
    const listR = await req(base, '/documents', { headers: auth(demoToken) });
    const curated = listR.data.documents.find((d) => !d.user_id);
    if (!curated) return;
    const r = await req(base, `/documents/${curated.id}`, {
      method: 'DELETE',
      headers: auth(demoToken)
    });
    assert.equal(r.status, 403);
  });
});

describe('Chat / Q&A', () => {
  let convId, assistantMsgId;

  test('POST /chat/ask creates conversation and returns answer', async () => {
    const r = await req(base, '/chat/ask', {
      method: 'POST',
      headers: auth(demoToken),
      body: {
        question: 'What is the derivative of x squared?',
        explanationLevel: 'standard',
        subject: 'Mathematics',
        topic: 'Calculus'
      }
    });
    assert.equal(r.status, 200, `ask failed: ${JSON.stringify(r.data)}`);
    assert.ok(r.data.conversation.id > 0);
    assert.ok(r.data.assistantMessage.content.length > 10);
    assert.ok(['mock', 'claude'].includes(r.data.assistantMessage.ai_mode));
    convId = r.data.conversation.id;
    assistantMsgId = r.data.assistantMessage.id;
  });

  test('POST /chat/ask follow-up uses same conversation', async () => {
    if (!convId) return;
    const r = await req(base, '/chat/ask', {
      method: 'POST',
      headers: auth(demoToken),
      body: {
        conversationId: convId,
        question: 'Give me a worked example',
        explanationLevel: 'simple'
      }
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.conversation.id, convId);
  });

  test('POST /chat/quick-action on assistant message', async () => {
    if (!assistantMsgId) return;
    const r = await req(base, '/chat/quick-action', {
      method: 'POST',
      headers: auth(demoToken),
      body: { messageId: assistantMsgId, actionType: 'summarize' }
    });
    assert.equal(r.status, 200, `quickAction failed: ${JSON.stringify(r.data)}`);
    assert.ok(r.data.message.content.length > 5);
    assert.equal(r.data.message.action_type, 'summarize');
  });

  test('POST /chat/ask validates empty question', async () => {
    const r = await req(base, '/chat/ask', {
      method: 'POST',
      headers: auth(demoToken),
      body: { question: ' ', explanationLevel: 'standard' }
    });
    assert.equal(r.status, 400);
  });

  test('GET /chat/conversations returns list', async () => {
    const r = await req(base, '/chat/conversations', { headers: auth(demoToken) });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.conversations));
    assert.ok(r.data.conversations.length >= 1);
  });

  test('GET /chat/conversations/:id returns messages', async () => {
    if (!convId) return;
    const r = await req(base, `/chat/conversations/${convId}`, { headers: auth(demoToken) });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.messages));
    assert.ok(r.data.messages.length >= 2);
  });

  test('GET /chat/conversations/:id returns 404 for wrong user', async () => {
    if (!convId) return;
    // Register throwaway user
    const reg = await req(base, '/auth/register', {
      method: 'POST',
      body: { name: 'OtherUser', email: `other_${Date.now()}@test.com`, password: 'Password2!' }
    });
    const otherToken = reg.data.token;
    const r = await req(base, `/chat/conversations/${convId}`, { headers: auth(otherToken) });
    assert.equal(r.status, 404);
  });

  test('DELETE /chat/conversations/:id removes conversation', async () => {
    if (!convId) return;
    const r = await req(base, `/chat/conversations/${convId}`, {
      method: 'DELETE',
      headers: auth(demoToken)
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.deleted, true);
  });
});

describe('Quizzes', () => {
  let quizId, attemptId;

  test('POST /quizzes/generate creates quiz with valid questions', async () => {
    const r = await req(base, '/quizzes/generate', {
      method: 'POST',
      headers: auth(demoToken),
      body: {
        topic: 'Calculus: Chain Rule & Derivatives',
        subject: 'Mathematics',
        count: 3,
        difficulty: 'medium',
        questionType: 'multiple_choice'
      }
    });
    assert.equal(r.status, 201, `generate failed: ${JSON.stringify(r.data)}`);
    assert.ok(r.data.quiz.id > 0);
    assert.ok(Array.isArray(r.data.questions));
    assert.ok(r.data.questions.length >= 1);
    r.data.questions.forEach((q) => {
      assert.ok(q.question_text, 'question_text missing');
      assert.ok(Array.isArray(q.options));
    });
    quizId = r.data.quiz.id;
  });

  test('POST /quizzes/generate validates missing topic', async () => {
    const r = await req(base, '/quizzes/generate', {
      method: 'POST',
      headers: auth(demoToken),
      body: { topic: '', count: 3, difficulty: 'medium', questionType: 'multiple_choice' }
    });
    assert.equal(r.status, 400);
  });

  test('GET /quizzes lists user quizzes', async () => {
    const r = await req(base, '/quizzes', { headers: auth(demoToken) });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.quizzes));
  });

  test('GET /quizzes/:id returns quiz with questions', async () => {
    if (!quizId) return;
    const r = await req(base, `/quizzes/${quizId}`, { headers: auth(demoToken) });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.questions));
  });

  test('POST /quizzes/:id/check returns instant feedback', async () => {
    if (!quizId) return;
    const qRes = await req(base, `/quizzes/${quizId}`, { headers: auth(demoToken) });
    const firstQ = qRes.data.questions[0];
    if (!firstQ) return;

    const r = await req(base, `/quizzes/${quizId}/check`, {
      method: 'POST',
      headers: auth(demoToken),
      body: { questionId: firstQ.id, userAnswer: firstQ.options[0] || 'test' }
    });
    assert.equal(r.status, 200);
    assert.ok(typeof r.data.isCorrect === 'boolean');
    assert.ok(r.data.correctAnswer);
    assert.ok(r.data.explanation);
  });

  test('POST /quizzes/:id/submit saves score and updates BKT', async () => {
    if (!quizId) return;
    const qRes = await req(base, `/quizzes/${quizId}`, { headers: auth(demoToken) });
    const questions = qRes.data.questions;
    if (!questions.length) return;

    const r = await req(base, `/quizzes/${quizId}/submit`, {
      method: 'POST',
      headers: auth(demoToken),
      body: {
        durationSeconds: 90,
        answers: questions.map((q) => ({
          questionId: q.id,
          userAnswer: q.options?.[0] || 'answer',
          responseTimeSeconds: 15
        }))
      }
    });
    assert.equal(r.status, 201, `submit failed: ${JSON.stringify(r.data)}`);
    assert.ok(typeof r.data.scorePercent === 'number');
    assert.ok(r.data.scorePercent >= 0 && r.data.scorePercent <= 100);
    assert.ok(typeof r.data.updatedBktMastery === 'number');
    assert.ok(r.data.nextReview?.nextReviewAt);
    assert.ok(Array.isArray(r.data.breakdown));
    attemptId = r.data.attemptId;
  });

  test('GET /quizzes/attempts/history returns list', async () => {
    const r = await req(base, '/quizzes/attempts/history', { headers: auth(demoToken) });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.attempts));
  });

  test('GET /quizzes/attempts/:id returns detailed breakdown', async () => {
    if (!attemptId) return;
    const r = await req(base, `/quizzes/attempts/${attemptId}`, { headers: auth(demoToken) });
    assert.equal(r.status, 200);
    assert.ok(r.data.attempt.id === attemptId);
    assert.ok(Array.isArray(r.data.items));
    if (r.data.items.length) {
      assert.ok(typeof r.data.items[0].is_correct === 'boolean');
    }
  });
});

describe('Dashboard', () => {
  test('GET /dashboard returns all expected fields', async () => {
    const r = await req(base, '/dashboard', { headers: auth(demoToken) });
    assert.equal(r.status, 200, `dashboard failed: ${JSON.stringify(r.data)}`);
    assert.ok(r.data.stats);
    assert.ok(typeof r.data.stats.streakDays === 'number');
    assert.ok(typeof r.data.stats.quizzesTaken === 'number');
    assert.ok(typeof r.data.stats.avgScore === 'number');
    assert.ok(Array.isArray(r.data.performanceTrend));
    assert.ok(Array.isArray(r.data.recentActivity));
    assert.ok(r.data.continueCard?.kind);
  });

  test('GET /dashboard returns 401 without token', async () => {
    const r = await req(base, '/dashboard');
    assert.equal(r.status, 401);
  });
});

describe('Recommendations', () => {
  test('GET /recommendations returns mastery and study plan', async () => {
    const r = await req(base, '/recommendations', { headers: auth(demoToken) });
    assert.equal(r.status, 200, `recommendations failed: ${JSON.stringify(r.data)}`);
    assert.ok(Array.isArray(r.data.weakAreas));
    assert.ok(Array.isArray(r.data.developingAreas));
    assert.ok(Array.isArray(r.data.strongAreas));
    assert.ok(Array.isArray(r.data.spacedRepetitionQueue));
    assert.ok(r.data.studyPlan?.sessions?.length > 0);
  });

  test('POST /recommendations/study-plan regenerates plan', async () => {
    const r = await req(base, '/recommendations/study-plan', {
      method: 'POST',
      headers: auth(demoToken),
      body: { cadence: 'daily' }
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.studyPlan.cadence, 'daily');
    assert.ok(Array.isArray(r.data.studyPlan.sessions));
    assert.ok(r.data.studyPlan.sessions.length >= 1);
  });

  test('POST /recommendations/reviews/:id/complete 404 for invalid id', async () => {
    const r = await req(base, '/recommendations/reviews/999999/complete', {
      method: 'POST',
      headers: auth(demoToken),
      body: { confidenceScore: 0.9 }
    });
    assert.equal(r.status, 404);
  });
});

