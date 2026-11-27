import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

let dbInstance = null;

export function getDb(customPath = null) {
  if (dbInstance && !customPath) {
    return dbInstance;
  }

  const targetPath = customPath || config.dbPath;
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (targetPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  initSchema(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      preferred_level TEXT NOT NULL DEFAULT 'standard' CHECK (preferred_level IN ('simple', 'standard', 'advanced')),
      theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
      daily_goal_minutes INTEGER NOT NULL DEFAULT 30,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      topic TEXT NOT NULL,
      source_type TEXT NOT NULL CHECK (source_type IN ('upload_pdf', 'upload_text', 'curated_kb')),
      source_reference TEXT NOT NULL,
      license TEXT NOT NULL DEFAULT 'user_provided',
      content TEXT NOT NULL,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS document_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      chunk_text TEXT NOT NULL,
      embedding_json TEXT NOT NULL,
      token_count INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chunks_document ON document_chunks(document_id);

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT 'General',
      topic TEXT NOT NULL DEFAULT 'General',
      explanation_level TEXT NOT NULL DEFAULT 'standard' CHECK (explanation_level IN ('simple', 'standard', 'advanced')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      explanation_level TEXT NOT NULL DEFAULT 'standard',
      citations_json TEXT NOT NULL DEFAULT '[]',
      insufficient_evidence INTEGER NOT NULL DEFAULT 0,
      ai_mode TEXT NOT NULL DEFAULT 'mock' CHECK (ai_mode IN ('claude', 'mock')),
      action_type TEXT NOT NULL DEFAULT 'ask',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);

    CREATE TABLE IF NOT EXISTS quizzes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      topic TEXT NOT NULL,
      difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
      question_type TEXT NOT NULL CHECK (question_type IN ('multiple_choice', 'true_false', 'short_answer', 'mixed')),
      source_type TEXT NOT NULL DEFAULT 'topic' CHECK (source_type IN ('topic', 'notes', 'pdf', 'kb_dataset')),
      source_notes_preview TEXT,
      ai_mode TEXT NOT NULL DEFAULT 'mock' CHECK (ai_mode IN ('claude', 'mock')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quiz_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      question_index INTEGER NOT NULL,
      question_type TEXT NOT NULL CHECK (question_type IN ('multiple_choice', 'true_false', 'short_answer')),
      question_text TEXT NOT NULL,
      options_json TEXT NOT NULL DEFAULT '[]',
      correct_answer TEXT NOT NULL,
      explanation TEXT NOT NULL,
      topic TEXT NOT NULL,
      subtopic TEXT NOT NULL DEFAULT 'Core Concepts',
      difficulty TEXT NOT NULL DEFAULT 'medium',
      source TEXT NOT NULL DEFAULT 'StudyBuddy',
      source_reference TEXT NOT NULL DEFAULT 'AI Generated',
      license TEXT NOT NULL DEFAULT 'user_generated'
    );

    CREATE INDEX IF NOT EXISTS idx_quiz_questions_quiz ON quiz_questions(quiz_id);

    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      score_percent REAL NOT NULL,
      correct_count INTEGER NOT NULL,
      total_questions INTEGER NOT NULL,
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      is_synthetic INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user ON quiz_attempts(user_id, completed_at);

    CREATE TABLE IF NOT EXISTS quiz_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
      user_answer TEXT NOT NULL,
      is_correct INTEGER NOT NULL,
      response_time_seconds REAL NOT NULL DEFAULT 0,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS topic_mastery (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      topic TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT 'General',
      baseline_accuracy REAL NOT NULL DEFAULT 0.5,
      bkt_mastery REAL NOT NULL DEFAULT 0.25,
      bkt_params_json TEXT NOT NULL,
      attempts_count INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      questions_asked_count INTEGER NOT NULL DEFAULT 0,
      last_practiced_at TEXT,
      UNIQUE(user_id, topic)
    );

    CREATE TABLE IF NOT EXISTS review_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      topic TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT 'General',
      interval_days REAL NOT NULL DEFAULT 1.0,
      ease_factor REAL NOT NULL DEFAULT 2.5,
      repetitions INTEGER NOT NULL DEFAULT 0,
      lapses INTEGER NOT NULL DEFAULT 0,
      last_reviewed_at TEXT,
      next_review_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due', 'scheduled', 'completed')),
      completed_at TEXT,
      UNIQUE(user_id, topic)
    );

    CREATE TABLE IF NOT EXISTS study_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cadence TEXT NOT NULL CHECK (cadence IN ('daily', 'weekly')),
      plan_json TEXT NOT NULL,
      ai_mode TEXT NOT NULL DEFAULT 'mock' CHECK (ai_mode IN ('claude', 'mock')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      activity_type TEXT NOT NULL CHECK (activity_type IN ('chat', 'quiz', 'review', 'upload')),
      title TEXT NOT NULL,
      topic TEXT,
      target_path TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_logs(user_id, created_at);

    CREATE TABLE IF NOT EXISTS kb_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id TEXT UNIQUE NOT NULL,
      subject TEXT NOT NULL,
      topic TEXT NOT NULL,
      subtopic TEXT NOT NULL DEFAULT 'Core Concepts',
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      explanation TEXT NOT NULL,
      difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
      source TEXT NOT NULL DEFAULT 'StudyBuddy',
      source_reference TEXT NOT NULL DEFAULT '',
      license TEXT NOT NULL DEFAULT 'CC-BY-4.0',
      question_type TEXT NOT NULL DEFAULT 'multiple_choice' CHECK (question_type IN ('multiple_choice', 'true_false', 'short_answer')),
      options_json TEXT NOT NULL DEFAULT '[]',
      correct_answer TEXT NOT NULL,
      is_verified INTEGER NOT NULL DEFAULT 1,
      is_synthetic INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_kb_questions_subject ON kb_questions(subject, topic);
  `);
}

