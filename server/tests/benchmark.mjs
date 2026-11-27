/**
 * StudyBuddy API & AI/ML Benchmark
 * Measures response time, throughput, and ML/RAG metric samples.
 */

import { createApp } from '../src/index.js';
import { retrieveRelevantChunks } from '../src/services/rag.js';
import { getMasterySummary } from '../src/services/knowledgeTracing.js';
import { getSpacedRepetitionQueue } from '../src/services/spacedRepetition.js';
import { ensureSeedData } from '../src/db/seed.js';
import { getDb, closeDb } from '../src/db/database.js';

function timer() {
  const start = performance.now();
  return () => Number((performance.now() - start).toFixed(2));
}

function stats(arr) {
  if (!arr.length) return { count: 0 };
  const sorted = [...arr].sort((a, b) => a - b);
  const avg = arr.reduce((s, v) => s + v, 0) / arr.length;
  return {
    count: arr.length,
    avg_ms: Number(avg.toFixed(2)),
    p50_ms: sorted[Math.floor(arr.length * 0.5)],
    p95_ms: sorted[Math.floor(arr.length * 0.95)],
    min_ms: sorted[0],
    max_ms: sorted[sorted.length - 1]
  };
}

async function httpReq(base, path, opts = {}) {
  const headers = { 'content-type': 'application/json', ...(opts.headers || {}) };
  const res = await fetch(`${base}${path}`, {
    ...opts,
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

async function run() {
  const app = createApp({ seed: true });
  const server = app.listen(0);
  const { port } = server.address();
  const base = `http://localhost:${port}/api`;

  const demoR = await httpReq(base, '/auth/demo', { method: 'POST' });
  const token = demoR.data.token;
  const userId = demoR.data.user.id;
  const authHeader = `Bearer ${token}`;

  const results = { timestamp: new Date().toISOString(), benchmarks: {} };

  // ── 1. Auth Endpoints ──────────────────────────────────────────────────────
  const authTimes = [];
  for (let i = 0; i < 8; i++) {
    const t = timer();
    await httpReq(base, '/auth/login', {
      method: 'POST',
      body: { email: 'alex@studybuddy.edu', password: 'StudyBuddy123!' }
    });
    authTimes.push(t());
  }
  results.benchmarks.auth_login = stats(authTimes);

  // ── 2. Dashboard ───────────────────────────────────────────────────────────
  const dashTimes = [];
  for (let i = 0; i < 6; i++) {
    const t = timer();
    await httpReq(base, '/dashboard', { headers: { authorization: authHeader } });
    dashTimes.push(t());
  }
  results.benchmarks.dashboard_get = stats(dashTimes);

  // ── 3. Chat / Ask (AI endpoint - Mock mode) ────────────────────────────────
  const chatTimes = [];
  for (let i = 0; i < 4; i++) {
    const t = timer();
    await httpReq(base, '/chat/ask', {
      method: 'POST',
      headers: { authorization: authHeader },
      body: { question: `Test question ${i + 1}: Explain the Chain Rule`, explanationLevel: 'standard' }
    });
    chatTimes.push(t());
  }
  results.benchmarks.chat_ask_mock_ai = stats(chatTimes);

  // ── 4. Quiz Generate (Mock mode) ───────────────────────────────────────────
  const quizTimes = [];
  for (let i = 0; i < 3; i++) {
    const t = timer();
    await httpReq(base, '/quizzes/generate', {
      method: 'POST',
      headers: { authorization: authHeader },
      body: { topic: 'Binary Search', subject: 'Computer Science', count: 5, difficulty: 'medium', questionType: 'multiple_choice' }
    });
    quizTimes.push(t());
  }
  results.benchmarks.quiz_generate_mock_ai = stats(quizTimes);

  // ── 5. RAG Retrieval (In-process) ─────────────────────────────────────────
  const ragTimes = [];
  const ragQueries = [
    'chain rule composite function derivative',
    'binary search O(log n) sorted array',
    'Bayesian knowledge tracing mastery latent state',
    'photosynthesis Calvin cycle chloroplast',
    'spaced repetition SM-2 interval ease factor'
  ];

  let ragHits = 0;
  for (const q of ragQueries) {
    const t = timer();
    const r = retrieveRelevantChunks({ userId, query: q, topK: 4 });
    ragTimes.push(t());
    if (!r.insufficientEvidence && r.results.length > 0) ragHits++;
  }

  results.benchmarks.rag_retrieval = {
    ...stats(ragTimes),
    hit_rate_vs_curated_kb: `${ragHits}/${ragQueries.length} (${Math.round((ragHits / ragQueries.length) * 100)}%)`
  };

  // ── 6. BKT + Spaced Repetition (In-process) ───────────────────────────────
  const bktTimes = [];
  for (let i = 0; i < 10; i++) {
    const t = timer();
    getMasterySummary(userId);
    bktTimes.push(t());
  }
  results.benchmarks.bkt_mastery_summary = stats(bktTimes);

  const srTimes = [];
  for (let i = 0; i < 10; i++) {
    const t = timer();
    getSpacedRepetitionQueue(userId);
    srTimes.push(t());
  }
  results.benchmarks.spaced_repetition_queue = stats(srTimes);

  // ── 7. Recommendations endpoint ───────────────────────────────────────────
  const recTimes = [];
  for (let i = 0; i < 4; i++) {
    const t = timer();
    await httpReq(base, '/recommendations', { headers: { authorization: authHeader } });
    recTimes.push(t());
  }
  results.benchmarks.recommendations_get = stats(recTimes);

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log('\n╔══════════════════════════════════════════════════════════════╗');
  console.log('║          StudyBuddy API & AI/ML Benchmark Results           ║');
  console.log('╚══════════════════════════════════════════════════════════════╝\n');

  for (const [name, m] of Object.entries(results.benchmarks)) {
    const label = name.padEnd(30);
    if (typeof m.avg_ms === 'number') {
      console.log(`  ${label}  avg=${m.avg_ms}ms  p95=${m.p95_ms}ms  n=${m.count}`);
    } else {
      console.log(`  ${label}  ${JSON.stringify(m)}`);
    }
  }

  console.log('\n──────────────────────────────────────────────────────────────');
  console.log(`  RAG hit rate: ${results.benchmarks.rag_retrieval.hit_rate_vs_curated_kb}`);
  console.log('  Note: AI latencies reflect Mock AI Mode (no network call).');
  console.log('        Claude API benchmarks require ANTHROPIC_API_KEY set.');
  console.log('──────────────────────────────────────────────────────────────\n');

  server.close();
  closeDb();
}

run().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});

