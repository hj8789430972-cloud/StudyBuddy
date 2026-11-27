import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { getDb, closeDb } from '../../server/src/db/database.js';
import { indexDocument } from '../../server/src/services/rag.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

const require = createRequire(path.join(rootDir, 'server', 'package.json'));
const dotenv = require('dotenv');
dotenv.config({ path: path.join(rootDir, '.env') });

const KB_JSON_PATH = path.join(rootDir, 'data', 'educational_knowledge_base.json');

function runIngestion() {
  if (!fs.existsSync(KB_JSON_PATH)) {
    throw new Error(`Knowledge base JSON file not found at ${KB_JSON_PATH}`);
  }

  const raw = fs.readFileSync(KB_JSON_PATH, 'utf-8');
  const entries = JSON.parse(raw);
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('Knowledge base JSON must contain a non-empty array of entries.');
  }

  const db = getDb();

  const existingCheckStmt = db.prepare('SELECT id FROM kb_questions WHERE question_id = ?');
  const upsertStmt = db.prepare(`
    INSERT INTO kb_questions (
      question_id, subject, topic, subtopic, question, answer, explanation,
      difficulty, source, source_reference, license, question_type,
      options_json, correct_answer, is_verified, is_synthetic
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)
    ON CONFLICT(question_id) DO UPDATE SET
      subject = excluded.subject,
      topic = excluded.topic,
      subtopic = excluded.subtopic,
      question = excluded.question,
      answer = excluded.answer,
      explanation = excluded.explanation,
      difficulty = excluded.difficulty,
      source = excluded.source,
      source_reference = excluded.source_reference,
      license = excluded.license,
      question_type = excluded.question_type,
      options_json = excluded.options_json,
      correct_answer = excluded.correct_answer,
      is_verified = 1,
      is_synthetic = 0
  `);

  let insertedCount = 0;
  let updatedCount = 0;
  const subjectStats = {};
  const typeStats = {};
  const difficultyStats = {};
  const grouped = new Map();

  db.exec('BEGIN');
  try {
    for (const item of entries) {
      if (!item.question_id || !item.subject || !item.topic || !item.question || !item.correct_answer) {
        throw new Error(`Invalid KB entry missing required fields: ${JSON.stringify(item)}`);
      }

      const alreadyExists = Boolean(existingCheckStmt.get(item.question_id));
      const optionsJson = JSON.stringify(Array.isArray(item.options) ? item.options : []);

      upsertStmt.run(
        item.question_id,
        item.subject,
        item.topic,
        item.subtopic || 'Core Concepts',
        item.question,
        item.answer || item.correct_answer,
        item.explanation || '',
        item.difficulty || 'medium',
        item.source || 'StudyBuddy',
        item.source_reference || '',
        item.license || 'CC-BY-4.0',
        item.question_type || 'multiple_choice',
        optionsJson,
        item.correct_answer
      );

      if (alreadyExists) {
        updatedCount += 1;
      } else {
        insertedCount += 1;
      }

      subjectStats[item.subject] = (subjectStats[item.subject] || 0) + 1;
      const qType = item.question_type || 'multiple_choice';
      typeStats[qType] = (typeStats[qType] || 0) + 1;
      const diff = item.difficulty || 'medium';
      difficultyStats[diff] = (difficultyStats[diff] || 0) + 1;

      const groupKey = `${item.subject}::${item.topic}`;
      if (!grouped.has(groupKey)) {
        grouped.set(groupKey, {
          subject: item.subject,
          topic: item.topic,
          items: []
        });
      }
      grouped.get(groupKey).items.push(item);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  // Group entries by subject + topic and index as curated_kb RAG documents
  const findDocStmt = db.prepare(
    "SELECT id, content, chunk_count FROM documents WHERE user_id IS NULL AND source_type = 'curated_kb' AND title = ?"
  );
  const deleteDocStmt = db.prepare('DELETE FROM documents WHERE id = ?');

  let docsIndexed = 0;
  let docsUpdated = 0;
  let docsSkipped = 0;
  let chunksCreated = 0;

  for (const group of grouped.values()) {
    const title = `${group.subject}: ${group.topic} — Knowledge Base`;
    const sources = [...new Set(group.items.map((i) => i.source).filter(Boolean))];
    const sourceReference = sources.join('; ') || 'StudyBuddy Educational Knowledge Base';
    const licenses = [...new Set(group.items.map((i) => i.license).filter(Boolean))];
    const license = licenses.join(', ') || 'CC-BY-4.0';

    const content = group.items
      .map(
        (i) =>
          `[${i.subtopic || group.topic}] Q: ${i.question}\nAnswer: ${i.correct_answer}\nExplanation: ${i.explanation}`
      )
      .join('\n\n');

    const existingDoc = findDocStmt.get(title);
    if (existingDoc) {
      if (existingDoc.content === content) {
        docsSkipped += 1;
        continue;
      }
      deleteDocStmt.run(existingDoc.id);
      const { chunkCount } = indexDocument({
        userId: null,
        title,
        subject: group.subject,
        topic: group.topic,
        sourceType: 'curated_kb',
        sourceReference,
        license,
        content
      });
      docsUpdated += 1;
      chunksCreated += chunkCount;
    } else {
      const { chunkCount } = indexDocument({
        userId: null,
        title,
        subject: group.subject,
        topic: group.topic,
        sourceType: 'curated_kb',
        sourceReference,
        license,
        content
      });
      docsIndexed += 1;
      chunksCreated += chunkCount;
    }
  }

  const totalKbQuestions = db.prepare('SELECT COUNT(*) AS cnt FROM kb_questions').get().cnt;
  const totalCuratedDocs = db
    .prepare("SELECT COUNT(*) AS cnt FROM documents WHERE source_type = 'curated_kb'")
    .get().cnt;
  const totalChunks = db.prepare('SELECT COUNT(*) AS cnt FROM document_chunks').get().cnt;

  console.log('=== StudyBuddy Educational Knowledge Base Ingestion Report ===');
  console.log(`Source file:          ${path.relative(rootDir, KB_JSON_PATH)}`);
  console.log(`Entries processed:    ${entries.length}`);
  console.log(`kb_questions added:   ${insertedCount}`);
  console.log(`kb_questions updated: ${updatedCount}`);
  console.log(`kb_questions total:   ${totalKbQuestions}`);
  console.log('\nBreakdown by Subject:');
  for (const [subj, cnt] of Object.entries(subjectStats)) {
    console.log(`  - ${subj}: ${cnt}`);
  }
  console.log('\nBreakdown by Question Type:');
  for (const [qt, cnt] of Object.entries(typeStats)) {
    console.log(`  - ${qt}: ${cnt}`);
  }
  console.log('\nBreakdown by Difficulty:');
  for (const [d, cnt] of Object.entries(difficultyStats)) {
    console.log(`  - ${d}: ${cnt}`);
  }
  console.log('\nRAG Document Indexing:');
  console.log(`  - Subject+Topic groups: ${grouped.size}`);
  console.log(`  - Documents indexed:    ${docsIndexed}`);
  console.log(`  - Documents updated:    ${docsUpdated}`);
  console.log(`  - Documents skipped:    ${docsSkipped}`);
  console.log(`  - New chunks created:   ${chunksCreated}`);
  console.log(`  - Total curated_kb docs:${totalCuratedDocs}`);
  console.log(`  - Total DB chunks:      ${totalChunks}`);
  console.log('==============================================================');
}

try {
  runIngestion();
} finally {
  closeDb();
}
