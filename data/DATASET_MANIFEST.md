# Dataset Manifest

This manifest documents every educational dataset referenced, curated, or processed by StudyBuddy, including verified licensing terms, intended uses, database ingestion, split methodology, and known limitations.

## 1. Curated Educational Knowledge Base (Included in Repository)

| Artifact | Path | Record Count | License & Attribution | Purpose & Storage |
| :--- | :--- | :--- | :--- | :--- |
| **Educational Knowledge Base Q&A Bank** | `data/educational_knowledge_base.json` | 164 verified Q&A entries across 7 subjects | `CC-BY-4.0` (Attributed to OpenStax Calculus Vol. 1–2, Introductory Statistics, University Physics Vol. 1–2, Chemistry 2e, Biology 2e, OpenDSA, MIT OCW, and StudyBuddy Open Curriculum) | Ground-truth Q&A items across Mathematics (30), Physics (24), Chemistry (24), Biology (24), Computer Science (30), English & Critical Reading (18), and General Science (14). Mix of ~50% `multiple_choice`, ~25% `true_false`, and ~25% `short_answer`. Ingested into SQLite `kb_questions` and grouped by `subject + topic` into RAG `documents` / `document_chunks` via `node data/scripts/ingest_kb.js`. |
| **Curated Curriculum Notes** | `server/src/db/seed.js` | 12 multi-paragraph curriculum documents | `CC-BY-4.0 (StudyBuddy Original)` | Provides immediate RAG citations on first launch across Calculus, Algorithms & Complexity, Data Structures, DBMS & SQL, Probability & Bayes' Theorem, Newton's Laws & Kinematics, Chemical Bonding, Cellular Respiration, Genetics & DNA, Scientific Method, Reading Comprehension, and Grammar & Rhetoric. |

### `data/educational_knowledge_base.json` Schema
Each record contains 14 structured fields:
- `question_id` (unique identifier, e.g., `MATH_001`)
- `subject`, `topic`, `subtopic`
- `question`, `answer`, `explanation` (with KaTeX-compatible `$...$` / `$$...$$` math formatting where applicable)
- `difficulty` (`easy` | `medium` | `hard`)
- `source`, `source_reference`, `license`
- `question_type` (`multiple_choice` | `true_false` | `short_answer`)
- `options` (4 strings for MCQ, `["True", "False"]` for T/F, `[]` for short answer)
- `correct_answer`

### Knowledge Base Ingestion (`data/scripts/ingest_kb.js`)
Running `node data/scripts/ingest_kb.js`:
1. Reads `data/educational_knowledge_base.json` and validates required schema fields.
2. Upserts all entries into the SQLite `kb_questions` table (`is_verified = 1`, `is_synthetic = 0`) used by `POST /api/quizzes/generate` to ground generated quizzes.
3. Groups entries by `(subject, topic)` and indexes them into `documents` and `document_chunks` (`source_type = 'curated_kb'`) via `indexDocument()` for hybrid lexical + dense RAG retrieval.
4. Supports idempotent re-runs without duplicating records or RAG documents.

## 2. External Educational Datasets (Official Sources)

| Dataset | Official Source URL | Version / Scope | License & Usage Restrictions | Intended Use in StudyBuddy | Local Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **RACE** (ReAding Comprehension Dataset From Examinations) | https://www.cs.cmu.edu/~glai1/data/race/ (Mirror: `ehovy/race` on Hugging Face) | ~27,933 passages / ~97,687 questions (middle & high school English exams) | **Non-commercial research purposes only.** Cannot reproduce, sell, or exploit passages/derived data commercially (CMU Terms of Use). | Multiple-choice reading comprehension evaluation & distractor structure reference. | Manual or online fetch via `download_datasets.py --dataset race` (not redistributed in repo). |
| **ASSISTments** (2009–2010, 2012–2013, 2017) | https://sites.google.com/site/assistmentsdata/home | Longitudinal math tutoring logs (millions of anonymized problem attempts) | **Free for research & educational use.** Strictly anonymized; if any PII is discovered in open text, users must not use it and must report/delete it immediately. Citation required. | Training & held-out evaluation of BKT mastery estimation and spaced-repetition urgency models. | Manual download after reviewing WPI PII terms (`data/raw/assistments/assistments.csv`). |
| **EdNet** (KT1–KT4) | https://github.com/riiid/ednet | Large-scale hierarchical TOEIC tutoring interactions from Santa | **CC BY-NC 4.0** (Attribution-NonCommercial 4.0 International, research only). | Cross-domain sequence evaluation for recommendation & response-time modeling. | Manual download per GitHub instructions (`data/raw/ednet/`). |
| **Student-Provided Notes & PDFs** | Uploaded locally by the student via StudyBuddy UI | User-supplied PDFs, TXT, Markdown notes, syllabi | Owned/provided by the individual student (`user_provided`). | Primary personalized RAG knowledge base for grounded Q&A citations and note-based quizzes. | Stored locally per user in SQLite `documents` & `document_chunks`. |

## 3. Sample, Synthetic & Held-Out Evaluation Artifacts

| Artifact | Path | Record Count | Labeling | Purpose & Limitations |
| :--- | :--- | :--- | :--- | :--- |
| **Sample Knowledge Base** | `data/sample/sample_knowledge_base.jsonl` | 6 structured records | `is_synthetic: true` | Demonstrates the knowledge base schema and preprocessing pipeline. |
| **Synthetic Student Interactions** | `data/sample/synthetic_student_interactions.csv` | 730+ anonymized interaction rows across 80 synthetic students | `is_synthetic: true` | Allows reproducible offline comparison of Baseline vs. BKT models without misrepresenting synthetic data as real student behavior. |
| **Verified Held-Out Q&A Eval Set** | `ml/eval_data/verified_qa_eval.json` | 10 passages / 15 eval queries (12 answerable, 3 out-of-scope) | `verified_eval_only` | Kept strictly separate from seed/training examples for unbiased Recall@K, MRR, and insufficient-evidence gate evaluation. |

## 4. Preprocessing & Split Pipeline

1. **Inspection & Cleaning (`data/scripts/preprocess_datasets.py`):**
   - Drops records missing required keys (`question_id`, `question`, `correct_answer`, `question_type`) or invalid response values.
   - Deduplicates questions by normalized text.
   - Validates every MCQ/True-False `correct_answer` against `options`.
   - Normalizes topic names via canonical mapping (`TOPIC_SYNONYMS`).
   - Screens text for email/phone PII patterns.
2. **Leak-Free Splitting:**
   - Deterministic hash-based 70% train / 15% validation / 15% test split grouped by `passage_id` (knowledge base) and `student_id` (interaction logs).
   - Exact split counts from the latest run are written to `data/processed/preprocessing_report.json`.

## 5. Known Limitations

- Raw RACE, ASSISTments, and EdNet archives are **not redistributed** inside this repository to respect CMU non-commercial terms, WPI PII rules, and Riiid CC BY-NC 4.0 licensing.
- Evaluation metrics reported on `synthetic_student_interactions.csv` reflect simulated Markov student dynamics and **must not** be extrapolated as real classroom generalization accuracy until evaluated on locally downloaded ASSISTments/EdNet data.
- While `data/educational_knowledge_base.json` provides 164 verified Q&A entries across 7 core subjects for quiz grounding and RAG retrieval, open-ended questions outside those topics still fall back cleanly to user-uploaded study notes or the insufficient-evidence indicator.
