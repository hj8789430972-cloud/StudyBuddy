import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

const KB_JSON_PATH = path.join(rootDir, 'data', 'educational_knowledge_base.json');
const SYNTHETIC_CSV_PATH = path.join(rootDir, 'data', 'sample', 'synthetic_student_interactions.csv');
const EVAL_JSON_PATH = path.join(rootDir, 'ml', 'eval_data', 'verified_qa_eval.json');

const REQUIRED_SUBJECTS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Computer Science',
  'English & Critical Reading',
  'General Science'
];

const VALID_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
const VALID_TYPES = new Set(['multiple_choice', 'true_false', 'short_answer']);

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/;

function validateKnowledgeBase() {
  const errors = [];
  if (!fs.existsSync(KB_JSON_PATH)) {
    return { errors: [`Missing knowledge base file: ${KB_JSON_PATH}`], stats: null };
  }

  let entries;
  try {
    entries = JSON.parse(fs.readFileSync(KB_JSON_PATH, 'utf-8'));
  } catch (err) {
    return { errors: [`Invalid JSON in educational_knowledge_base.json: ${err.message}`], stats: null };
  }

  if (!Array.isArray(entries) || entries.length < 100) {
    errors.push(`Expected at least 100 KB entries, found ${Array.isArray(entries) ? entries.length : 0}`);
  }

  const seenIds = new Set();
  const seenQuestions = new Set();
  const subjectCounts = {};
  const typeCounts = {};
  const difficultyCounts = {};

  for (let i = 0; i < (entries || []).length; i++) {
    const item = entries[i];
    const label = item?.question_id || `index:${i}`;

    const requiredFields = [
      'question_id',
      'subject',
      'topic',
      'subtopic',
      'question',
      'answer',
      'explanation',
      'difficulty',
      'source',
      'source_reference',
      'license',
      'question_type',
      'correct_answer'
    ];
    for (const field of requiredFields) {
      if (typeof item?.[field] !== 'string' || !item[field].trim()) {
        errors.push(`[${label}] Missing or empty required string field "${field}"`);
      }
    }

    if (item?.question_id) {
      if (seenIds.has(item.question_id)) {
        errors.push(`[${label}] Duplicate question_id: ${item.question_id}`);
      }
      seenIds.add(item.question_id);
    }

    if (item?.question) {
      const normQ = item.question.trim().toLowerCase().replace(/\s+/g, ' ');
      if (seenQuestions.has(normQ)) {
        errors.push(`[${label}] Duplicate question text`);
      }
      seenQuestions.add(normQ);

      const combinedText = `${item.question} ${item.answer || ''} ${item.explanation || ''}`;
      if (EMAIL_RE.test(combinedText) || PHONE_RE.test(combinedText)) {
        errors.push(`[${label}] Potential PII detected in text`);
      }
    }

    if (item?.difficulty && !VALID_DIFFICULTIES.has(item.difficulty)) {
      errors.push(`[${label}] Invalid difficulty "${item.difficulty}"`);
    }
    if (item?.question_type && !VALID_TYPES.has(item.question_type)) {
      errors.push(`[${label}] Invalid question_type "${item.question_type}"`);
    }

    if (item?.question_type === 'multiple_choice') {
      if (!Array.isArray(item.options) || item.options.length < 2) {
        errors.push(`[${label}] multiple_choice must have at least 2 options`);
      } else {
        const match = item.options.some(
          (o) => String(o).trim().toLowerCase() === String(item.correct_answer || '').trim().toLowerCase()
        );
        if (!match) {
          errors.push(`[${label}] correct_answer does not match any option`);
        }
      }
    } else if (item?.question_type === 'true_false') {
      if (!['True', 'False'].includes(item.correct_answer)) {
        errors.push(`[${label}] true_false correct_answer must be "True" or "False"`);
      }
    }

    if (item?.subject) {
      subjectCounts[item.subject] = (subjectCounts[item.subject] || 0) + 1;
    }
    if (item?.question_type) {
      typeCounts[item.question_type] = (typeCounts[item.question_type] || 0) + 1;
    }
    if (item?.difficulty) {
      difficultyCounts[item.difficulty] = (difficultyCounts[item.difficulty] || 0) + 1;
    }
  }

  for (const subj of REQUIRED_SUBJECTS) {
    if (!subjectCounts[subj]) {
      errors.push(`Missing required subject in KB: ${subj}`);
    }
  }

  return {
    errors,
    stats: {
      totalEntries: entries?.length || 0,
      subjectCounts,
      typeCounts,
      difficultyCounts
    }
  };
}

function validateSupportingArtifacts() {
  const errors = [];
  if (!fs.existsSync(SYNTHETIC_CSV_PATH)) {
    errors.push(`Missing synthetic student interactions CSV: ${SYNTHETIC_CSV_PATH}`);
  } else {
    const lines = fs.readFileSync(SYNTHETIC_CSV_PATH, 'utf-8').trim().split('\n');
    if (lines.length < 10) {
      errors.push('synthetic_student_interactions.csv has too few rows');
    }
  }

  if (!fs.existsSync(EVAL_JSON_PATH)) {
    errors.push(`Missing verified Q&A eval set: ${EVAL_JSON_PATH}`);
  } else {
    try {
      const evalData = JSON.parse(fs.readFileSync(EVAL_JSON_PATH, 'utf-8'));
      if (!evalData || !Array.isArray(evalData.corpus_passages) || !Array.isArray(evalData.eval_queries)) {
        errors.push('verified_qa_eval.json must contain corpus_passages and eval_queries arrays');
      }
    } catch (err) {
      errors.push(`Invalid JSON in verified_qa_eval.json: ${err.message}`);
    }
  }
  return errors;
}

const kbResult = validateKnowledgeBase();
const artifactErrors = validateSupportingArtifacts();
const allErrors = [...kbResult.errors, ...artifactErrors];

console.log('=== StudyBuddy Dataset Validation Report ===');
if (kbResult.stats) {
  console.log(`Total KB entries: ${kbResult.stats.totalEntries}`);
  console.log('Subjects:', kbResult.stats.subjectCounts);
  console.log('Question Types:', kbResult.stats.typeCounts);
  console.log('Difficulties:', kbResult.stats.difficultyCounts);
}

if (allErrors.length > 0) {
  console.error(`\nValidation FAILED with ${allErrors.length} error(s):`);
  for (const err of allErrors.slice(0, 25)) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('\nValidation PASSED: All schema, license, subject, answer-key, and PII checks succeeded.');
