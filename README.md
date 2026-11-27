# StudyBuddy — AI-Powered Personal Study Assistant

> A full-stack, production-quality study assistant that combines **Claude AI**, **RAG (Retrieval-Augmented Generation)**, **Bayesian Knowledge Tracing**, and **Spaced Repetition** to help students learn more effectively.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Prerequisites](#prerequisites)
3. [Quick Start](#quick-start)
4. [Environment Variables](#environment-variables)
5. [Running the App](#running-the-app)
6. [Seed Data & Demo User](#seed-data--demo-user)
7. [Running Tests](#running-tests)
8. [Running the Benchmark](#running-the-benchmark)
9. [Dataset Pipeline](#dataset-pipeline)
10. [ML Evaluation](#ml-evaluation)
11. [Component Architecture](#component-architecture)
12. [Mock AI Mode](#mock-ai-mode)
13. [Pages & Features](#pages--features)
14. [Known Limitations](#known-limitations)
15. [Project Structure](#project-structure)

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        Browser (React)                          │
│  LandingPage │ Auth │ Dashboard │ Chat │ Quiz │ Plan │ Settings │
└──────────────────────────┬──────────────────────────────────────┘
                           │  HTTP / JSON (Vite proxy in dev,
                           │  Express static serve in prod)
┌──────────────────────────▼──────────────────────────────────────┐
│                   Express API Server (Node.js)                  │
│                                                                 │
│  Routes: /api/auth  /api/chat  /api/quizzes                     │
│          /api/documents  /api/recommendations  /api/dashboard   │
│                                                                 │
│  ┌─────────────┐  ┌──────────────┐  ┌────────────────────────┐ │
│  │  RAG Engine │  │ BKT Tracer   │  │  Spaced Repetition     │ │
│  │  (Hybrid    │  │ (Bayesian    │  │  (SM-2 variant +       │ │
│  │  TF-IDF +   │  │  Knowledge   │  │  BKT mastery scaling)  │ │
│  │  dense sim) │  │  Tracing)    │  │                        │ │
│  └─────────────┘  └──────────────┘  └────────────────────────┘ │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │            Claude API  /  Mock AI Fallback              │   │
│  │  generateChatResponse · generateQuizWithAi · validate   │   │
│  └─────────────────────────────────────────────────────────┘   │
└──────────────────────────┬──────────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────────┐
│                  SQLite Database (node:sqlite)                  │
│  users · sessions · conversations · messages · documents        │
│  document_chunks · quizzes · quiz_questions · quiz_attempts     │
│  student_responses · topic_mastery · review_schedule           │
│  study_plans · audit_log                                       │
└─────────────────────────────────────────────────────────────────┘
```

**Data flow for a Chat question:**
1. Browser sends `POST /api/chat/ask` with `{message, conversationId, level}`
2. RAG retrieves top-K relevant chunks from student's uploaded documents
3. Retrieved context + question → Claude API (or Mock AI) → answer with citations
4. BKT updates topic mastery for topics detected in the question
5. Response (with LaTeX-rendered math, code blocks, citations) returned to browser

---

## Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Node.js | ≥ 22 (tested on 24) | Uses built-in `node:sqlite` module |
| npm | ≥ 10 | Bundled with Node.js |
| Python | ≥ 3.9 | For dataset pipeline and ML evaluation only |
| Python packages | numpy, pandas, scikit-learn, scipy | Pre-installed on most scientific envs; `pip install numpy pandas scikit-learn scipy` |

---

## Quick Start

```bash
# 1. Clone or unpack the project
cd /path/to/studybuddy

# 2. Copy the environment template and edit it
cp .env.example .env
# Optional: add your ANTHROPIC_API_KEY; without it the app runs in Mock AI Mode

# 3. Install all dependencies (server + client)
npm run install:all

# 4. Start development servers (Express on :3001, Vite on :5173)
npm run dev

# 5. Open in browser
open http://localhost:5173
```

The database is **auto-created and seeded** on the first server start. No manual migration steps needed.

---

## Environment Variables

Copy `.env.example` → `.env` and configure:

| Variable | Default | Required | Description |
|---|---|---|---|
| `PORT` | `3001` | No | Express server port |
| `NODE_ENV` | `development` | No | `development` or `production` |
| `JWT_SECRET` | *(dev value)* | **Yes in prod** | Min 32-char secret for JWT signing. Change before deploying! |
| `DB_PATH` | `./server/data/studybuddy.sqlite` | No | SQLite file path |
| `ANTHROPIC_API_KEY` | *(empty)* | No | Claude API key. If omitted, Mock AI Mode is used (clearly labeled) |
| `CLAUDE_MODEL` | `claude-3-5-sonnet-latest` | No | Claude model identifier |
| `CLIENT_ORIGIN` | `http://localhost:5173` | No | CORS allowed origin |
| `AI_RATE_LIMIT_WINDOW_MS` | `60000` | No | Rate limit window for AI endpoints (ms) |
| `AI_RATE_LIMIT_MAX` | `20` | No | Max AI requests per window per IP |

---

## Running the App

### Development (hot-reload)

```bash
npm run dev
# → Vite dev server: http://localhost:5173
# → Express API server: http://localhost:3001
```

### Production (built client served by Express)

```bash
npm run build        # Builds client/dist
npm start            # Starts Express; serves client/dist as static files
# → Open http://localhost:3001
```

### Individual servers

```bash
npm run dev:server   # Only Express server
npm run dev:client   # Only Vite dev server
```

---

## Seed Data & Demo User

The database is seeded automatically when the server starts for the first time (empty DB).

**Demo login credentials:**

| Field | Value |
|---|---|
| Email | `alex@studybuddy.edu` |
| Password | `StudyBuddy123!` |

The demo account includes:
- 6 knowledge base documents (mathematics, physics, computer science, biology, chemistry, history)
- 4 synthetic quiz attempts across topics (labeled `is_synthetic = 1`)
- Pre-computed BKT mastery scores and spaced repetition schedule
- Sample study plan

> **Note:** All pre-seeded student interaction data is synthetic and clearly labeled. It is never presented as real student behavior.

To re-seed (wipe and rebuild the database):

```bash
npm run seed
```

---

## Running Tests

```bash
# Run the full API integration test suite
npm test

# Or directly:
node --test server/tests/api.test.mjs
```

The test suite covers:
- Auth: register, login, demo login, /me, settings update
- Chat: conversation creation, ask question (Mock AI), quick-actions, delete conversation
- Documents: list, add text document, search, delete
- Quizzes: generate quiz, get quiz, answer checking, submission, history, attempt detail
- Recommendations: recommendations list, study plan generation, review completion
- Dashboard: stats, trend, activity, continue card, next-due review

**Tests run against a temporary in-memory database** and do not affect your development database.

---

## Running the Benchmark

```bash
node server/tests/benchmark.mjs
```

Benchmarks latency for all API endpoints and in-process RAG / BKT functions:

| Benchmark | What it measures |
|---|---|
| Auth – login | JWT auth flow |
| Chat – ask | Full RAG → Mock AI → response pipeline |
| Quizzes – generate | Quiz generation with Mock AI |
| Quizzes – submit | BKT + SR update on submission |
| Dashboard – stats | Aggregated stats query |
| RAG – retrieve (in-process) | Hybrid retrieval without HTTP overhead |
| BKT – update (in-process) | Bayesian posterior update |

Results are printed as a table with min/mean/p95/max/RPS metrics.

---

## Dataset Pipeline

StudyBuddy integrates three real educational datasets for evaluation and recommendation research. Raw datasets are **not bundled** in the repository due to licensing constraints. Use the scripts below to obtain and process them legally.

### Dataset Licenses at a Glance

| Dataset | License | Commercial Use | Download |
|---|---|---|---|
| RACE (CMU) | Research non-commercial | ❌ No | Hugging Face / CMU request |
| ASSISTments | Free for research | ❌ No | assistments.org/datasets |
| EdNet | CC BY-NC 4.0 | ❌ No | github.com/riiid/ednet |
| Synthetic KB (generated) | MIT (this project) | ✅ Yes | Auto-generated by script |

### Step 1 — Read dataset instructions

```bash
python3 data/scripts/download_datasets.py --instructions-only
```

This prints legal download instructions for each dataset without downloading anything.

### Step 2 — Generate synthetic sample data (always works, no download required)

```bash
python3 data/scripts/generate_sample_kb.py
```

Creates:
- `data/sample/knowledge_base.json` — 6 curated KB documents
- `data/sample/student_interactions.csv` — 730 synthetic student interaction records (all labeled `is_synthetic: true`)

### Step 3 — Preprocess datasets

```bash
# With synthetic sample data only (no real datasets needed):
python3 data/scripts/preprocess_datasets.py --include-sample

# After downloading real datasets (place in data/raw/):
python3 data/scripts/preprocess_datasets.py --race --assistments --ednet --include-sample
```

Preprocessing validates, deduplicates, normalizes, and splits data into train/val/test sets with group-aware splitting to prevent data leakage.

Outputs:
- `data/processed/knowledge_base_processed.json`
- `data/processed/student_interactions_processed.csv`
- `data/processed/preprocessing_report.json`

See [`data/DATASET_MANIFEST.md`](data/DATASET_MANIFEST.md) for full documentation.

---

## ML Evaluation

All evaluation scripts write results to `ml/results/`.

### RAG Evaluation

```bash
python3 ml/evaluate_rag.py
```

Compares **Baseline TF-IDF** vs **Hybrid TF-IDF + LSA (dense)** retrieval:

| Metric | Baseline | Hybrid |
|---|---|---|
| Recall@1 | — | — |
| Recall@3 | — | — |
| Recall@5 | — | — |
| MRR | — | — |
| Evidence gate accuracy | — | — |

*(Actual numbers are written to `ml/results/rag_eval_results.json` after running.)*

Evaluated against `ml/eval_data/verified_qa_eval.json` — 10 answerable + 5 out-of-scope queries with manually curated reference answers and gold passage IDs.

### Knowledge Tracing & Recommendation Evaluation

```bash
python3 ml/evaluate_kt_recs.py
```

Compares **Baseline (recency-weighted accuracy)** vs **BKT (Bayesian Knowledge Tracing)**:

| Metric | Baseline | BKT |
|---|---|---|
| AUC-ROC | — | — |
| Precision@3 | — | — |
| NDCG@3 | — | — |

*(Actual numbers written to `ml/results/kt_eval_results.json`.)*

### Quiz Generation Validity

```bash
python3 ml/evaluate_quiz_gen.py
```

Checks Mock AI quiz generation for:
- Structural validity (required fields present)
- Option/answer consistency (correct_answer exists in options)
- Answer key accuracy against KB

> **Note:** `evaluate_quiz_gen.py` can run standalone in Mock AI mode (no API key or server required when `--mock` flag is used).

### Run All Evaluations

```bash
npm run eval:all
```

---

## Component Architecture

This table shows which parts of StudyBuddy use the **Claude API**, **traditional algorithms**, or **ML models**:

| Feature | Claude API | Traditional Algorithm | ML Model |
|---|---|---|---|
| Chat answers | ✅ Primary | Mock AI fallback | — |
| Answer explanation levels (Simple/Standard/Advanced) | ✅ Prompt engineering | — | — |
| Follow-up / conversation memory | ✅ Message history context | — | — |
| RAG retrieval | — | ✅ Hybrid TF-IDF cosine | ✅ LSA dense similarity |
| Document chunking & indexing | — | ✅ Sliding window + IDF weighting | — |
| Quiz generation (structure) | ✅ Structured JSON output | — | — |
| Quiz generation (validation) | ✅ Secondary validation pass | ✅ Schema checking | — |
| Answer checking | ✅ Semantic match | ✅ Exact/fuzzy match | — |
| Knowledge tracing (mastery) | — | ✅ Recency-weighted baseline | ✅ Bayesian Knowledge Tracing (BKT) |
| Spaced repetition scheduling | — | ✅ SM-2 variant | — |
| Study plan generation | ✅ Plan narrative | ✅ BKT + SR queue fusion | — |
| Weak area detection | — | ✅ BKT posterior thresholding | — |
| Recommendation ranking | — | — | ✅ NDCG-optimized topic priority |
| PDF parsing | — | ✅ pdf-parse extraction | — |
| Rate limiting | — | ✅ Token bucket (express-rate-limit) | — |

---

## Mock AI Mode

When `ANTHROPIC_API_KEY` is not set (or is an empty string), StudyBuddy automatically runs in **Mock AI Mode**:

- All API responses include `"aiMode": "mock"` in the JSON body
- The UI displays a persistent **"Mock AI"** badge in the navigation bar
- Chat answers use RAG context + templated responses; they are clearly labeled as mock
- Quiz questions are generated from pre-defined templates (not Claude)
- Evaluation scripts clearly distinguish Mock AI results from real API results
- **Mock mode is fully functional** — all features work, all pages navigate correctly

> Mock AI Mode results **must not** be used as ground truth in research evaluations or presented as production AI output.

---

## Pages & Features

| Page | Route | Feature |
|---|---|---|
| Landing | `/` | Hero section, feature overview, CTA |
| Auth | `/auth` | Sign up / Log in tabs + demo login button |
| Dashboard | `/dashboard` | Study streak, avg score, topics mastered, trend chart, activity feed, continue card |
| Chat | `/chat` | Multi-conversation Q&A with RAG, level selector, quick-action buttons, math/code rendering, citations |
| Quiz Generator | `/quiz` | Topic/notes input, PDF upload, MC/T-F/short-answer, instant feedback, score screen |
| Quiz History | `/history` | Past attempts, wrong-answer review, retake links |
| Study Plan | `/study-plan` | BKT weak/strong areas, spaced repetition queue, daily/weekly sessions |
| Settings | `/settings` | Profile, preferences, knowledge base management |

---

## Known Limitations

| Issue | Impact | Workaround / Plan |
|---|---|---|
| `multer` 1.x (ReDoS vulnerability CVE-2022-24434) | Low — only triggered by malformed Content-Type; local dev use only | Upgrade to multer 2.x when stable; for production, proxy file uploads through a CDN or use signed upload URLs |
| SQLite (no concurrent writes) | Low — single-process dev server | Use PostgreSQL (`pg` driver) for production multi-process deployments |
| RAG dense similarity uses FNV hash approximation | Medium — not a real embedding model | Replace with `@xenova/transformers` (all-MiniLM-L6-v2) or call an embedding API for production |
| BKT parameters are fixed defaults (not fitted per student) | Medium — reduces personalization accuracy | Fit `p_transit`, `p_slip`, `p_guess` per topic from ASSISTments/EdNet data when available |
| Mock AI quiz generation is template-based | Low for dev | Use real Claude API key for production quality |
| Vite bundle > 500 kB warning (lucide-react + react-dom) | Low — dev warning only | Add `manualChunks` to `vite.config.js` for code-splitting in production |
| No email verification on signup | Medium — open registration | Add Nodemailer + token-based email verification for production |
| ASSISTments and EdNet require manual download | Low — only needed for real ML eval | Follow instructions in `data/README.md`; synthetic data works for all dev workflows |

---

## Project Structure

```
studybuddy/
├── .env.example              # Environment variable template
├── .gitignore
├── package.json              # Root scripts: dev, build, test, seed, eval:all
├── README.md                 # This file
│
├── client/                   # React + Tailwind CSS (Vite)
│   ├── index.html
│   ├── vite.config.js
│   ├── postcss.config.js
│   └── src/
│       ├── main.jsx
│       ├── App.jsx           # Routes, providers
│       ├── index.css         # Tailwind v4, KaTeX
│       ├── api/client.js     # All API calls (fetch wrapper)
│       ├── context/
│       │   ├── AuthContext.jsx
│       │   └── ThemeContext.jsx
│       ├── components/
│       │   ├── Layout.jsx     # Sidebar nav, mobile drawer, theme/mode badges
│       │   ├── MathMarkdown.jsx  # LaTeX + code block renderer
│       │   ├── TrendChart.jsx    # SVG score trend chart
│       │   └── UI.jsx            # Shared: Card, Button, Badge, AlertBanner, …
│       └── pages/
│           ├── LandingPage.jsx
│           ├── AuthPage.jsx
│           ├── DashboardPage.jsx
│           ├── ChatPage.jsx
│           ├── QuizGeneratorPage.jsx
│           ├── QuizHistoryPage.jsx
│           ├── StudyPlanPage.jsx
│           └── SettingsPage.jsx
│
├── server/                   # Node.js + Express API
│   ├── package.json
│   └── src/
│       ├── index.js          # Express app factory + server entry
│       ├── config.js         # Env loading, isMockAiMode flag
│       ├── db/
│       │   ├── database.js   # SQLite schema (node:sqlite), WAL mode
│       │   └── seed.js       # Demo user, KB docs, synthetic quiz data
│       ├── middleware/
│       │   ├── auth.js       # bcryptjs, JWT, requireAuth
│       │   ├── rateLimit.js  # AI + auth rate limiters
│       │   └── validate.js   # Zod schema validation
│       ├── routes/
│       │   ├── auth.js       # POST /register, /login, /demo, GET /me
│       │   ├── chat.js       # Conversations + RAG-powered /ask
│       │   ├── documents.js  # KB document management + PDF upload
│       │   ├── quizzes.js    # Quiz generation, check, submit
│       │   ├── recommendations.js  # Study plan, SR queue, reviews
│       │   └── dashboard.js  # Stats, trend, activity
│       └── services/
│           ├── claude.js           # Claude API + Mock AI fallback
│           ├── rag.js              # Hybrid retrieval (TF-IDF + dense)
│           ├── knowledgeTracing.js # BKT posterior + baseline
│           ├── spacedRepetition.js # SM-2 variant scheduler
│           ├── studyPlan.js        # Personalized plan builder
│           └── pdfParser.js        # pdf-parse wrapper
│   └── tests/
│       ├── api.test.mjs      # Integration tests (node:test)
│       └── benchmark.mjs     # Latency benchmarks
│
├── data/
│   ├── README.md             # Dataset documentation
│   ├── DATASET_MANIFEST.md   # Licensing, record counts, limitations
│   ├── raw/                  # Place downloaded datasets here (not in git)
│   ├── sample/               # Auto-generated synthetic sample data
│   ├── processed/            # Preprocessed/split data (auto-generated)
│   └── scripts/
│       ├── download_datasets.py    # Legal download instructions
│       ├── generate_sample_kb.py   # Synthetic KB + interaction generator
│       └── preprocess_datasets.py  # Validation, dedup, splitting
│
└── ml/
    ├── eval_data/
    │   └── verified_qa_eval.json   # 15 manually verified QA pairs
    ├── results/                    # Written by evaluation scripts
    ├── evaluate_rag.py             # Recall@K, MRR, evidence gate
    ├── evaluate_kt_recs.py         # AUC-ROC, Precision@K, NDCG@K
    └── evaluate_quiz_gen.py        # Quiz validity rate
```

---

## License

This project is provided for educational and development purposes.

- Application code: MIT License
- Synthetic sample data (`data/sample/`): MIT License
- RACE, ASSISTments, EdNet datasets: See [`data/DATASET_MANIFEST.md`](data/DATASET_MANIFEST.md) for individual licenses. **Non-commercial research only.**

---

*Built with ❤️ using React, Node.js, Claude AI, and open educational research.*

