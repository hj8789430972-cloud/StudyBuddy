import { getDb, closeDb } from './database.js';

const MIGRATIONS = [
  {
    id: '001_initial_schema',
    description: 'Core users, documents, chunks, conversations, quizzes, BKT mastery, spaced repetition, and study plans',
    up: (db) => {
      // Base tables are ensured by initSchema(db) in database.js
      db.exec('SELECT 1');
    }
  },
  {
    id: '002_performance_indexes',
    description: 'Add indexes for quiz attempts, topic mastery, and spaced repetition queries',
    up: (db) => {
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_kb_questions_subject_topic ON kb_questions(subject, topic);
        CREATE INDEX IF NOT EXISTS idx_documents_source_type ON documents(source_type);
        CREATE INDEX IF NOT EXISTS idx_topic_mastery_user ON topic_mastery(user_id, topic);
        CREATE INDEX IF NOT EXISTS idx_review_schedules_user_due ON review_schedules(user_id, next_review_at);
      `);
    }
  }
];

export function runMigrations(dbInstance = null) {
  const db = dbInstance || getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    db.prepare('SELECT id FROM schema_migrations').all().map((row) => row.id)
  );

  const newlyApplied = [];
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    db.exec('BEGIN');
    try {
      migration.up(db);
      db.prepare('INSERT INTO schema_migrations (id, description, applied_at) VALUES (?, ?, ?)').run(
        migration.id,
        migration.description,
        new Date().toISOString()
      );
      db.exec('COMMIT');
      newlyApplied.push(migration.id);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return {
    total: MIGRATIONS.length,
    newlyApplied,
    alreadyApplied: MIGRATIONS.length - newlyApplied.length
  };
}

if (process.argv[1] && process.argv[1].endsWith('migrations.js')) {
  const result = runMigrations();
  console.log('=== StudyBuddy Database Migrations ===');
  console.log(`Total migrations: ${result.total}`);
  console.log(`Already applied:  ${result.alreadyApplied}`);
  console.log(`Newly applied:    ${result.newlyApplied.length ? result.newlyApplied.join(', ') : 'none'}`);
  closeDb();
}
