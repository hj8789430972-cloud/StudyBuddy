import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { extractDocumentText } from '../services/pdfParser.js';
import { indexDocument, retrieveRelevantChunks } from '../services/rag.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
  fileFilter: (req, file, cb) => {
    const name = (file.originalname || '').toLowerCase();
    const ok =
      file.mimetype === 'application/pdf' ||
      file.mimetype.startsWith('text/') ||
      name.endsWith('.pdf') ||
      name.endsWith('.txt') ||
      name.endsWith('.md');
    if (!ok) {
      return cb(new Error('Only PDF, TXT, and Markdown files are supported.'));
    }
    cb(null, true);
  }
});

const textNoteSchema = z.object({
  title: z.string().trim().min(2).max(140),
  subject: z.string().trim().min(2).max(80).default('General'),
  topic: z.string().trim().min(2).max(100).default('General'),
  content: z.string().trim().min(30, 'Notes must be at least 30 characters').max(50_000)
});

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const docs = db.prepare(`
    SELECT id, user_id, title, subject, topic, source_type, source_reference, license, chunk_count, created_at,
           substr(content, 1, 220) AS preview
    FROM documents
    WHERE user_id IS NULL OR user_id = ?
    ORDER BY (user_id IS NULL) ASC, created_at DESC
  `).all(req.user.id);

  res.json({ documents: docs });
});

router.post('/text', requireAuth, validateBody(textNoteSchema), (req, res) => {
  const { title, subject, topic, content } = req.validatedBody;
  const { documentId, chunkCount } = indexDocument({
    userId: req.user.id,
    title,
    subject,
    topic,
    sourceType: 'upload_text',
    sourceReference: `Student Notes (${req.user.name})`,
    license: 'user_provided',
    content
  });

  const db = getDb();
  db.prepare(`
    INSERT INTO activity_logs (user_id, activity_type, title, topic, target_path, metadata_json, created_at)
    VALUES (?, 'upload', ?, ?, '/settings', ?, ?)
  `).run(
    req.user.id,
    `Added study notes "${title}"`,
    topic,
    JSON.stringify({ documentId, chunkCount }),
    new Date().toISOString()
  );

  res.status(201).json({ id: documentId, title, subject, topic, chunkCount });
});

router.post('/upload', requireAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please select a PDF, TXT, or Markdown file to upload.' });
    }

    const extractedText = await extractDocumentText(req.file);
    const title = (req.body.title || req.file.originalname || 'Uploaded Study Notes').trim().slice(0, 140);
    const subject = (req.body.subject || 'General').trim().slice(0, 80);
    const topic = (req.body.topic || title).trim().slice(0, 100);
    const isPdf = req.file.originalname?.toLowerCase().endsWith('.pdf') || req.file.mimetype === 'application/pdf';

    const { documentId, chunkCount } = indexDocument({
      userId: req.user.id,
      title,
      subject,
      topic,
      sourceType: isPdf ? 'upload_pdf' : 'upload_text',
      sourceReference: `Uploaded file: ${req.file.originalname}`,
      license: 'user_provided',
      content: extractedText
    });

    const db = getDb();
    db.prepare(`
      INSERT INTO activity_logs (user_id, activity_type, title, topic, target_path, metadata_json, created_at)
      VALUES (?, 'upload', ?, ?, '/settings', ?, ?)
    `).run(
      req.user.id,
      `Uploaded "${title}" (${chunkCount} indexed chunks)`,
      topic,
      JSON.stringify({ documentId, chunkCount }),
      new Date().toISOString()
    );

    res.status(201).json({
      id: documentId,
      title,
      subject,
      topic,
      chunkCount,
      extractedPreview: extractedText.slice(0, 240)
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Failed to process uploaded file.' });
  }
});

router.post('/search', requireAuth, (req, res) => {
  const query = String(req.body?.query || '').trim();
  if (!query) {
    return res.status(400).json({ error: 'Search query is required.' });
  }
  const retrieval = retrieveRelevantChunks({ userId: req.user.id, query, topK: 5 });
  res.json(retrieval);
});

router.delete('/:id', requireAuth, (req, res) => {
  const docId = Number(req.params.id);
  const db = getDb();
  const doc = db.prepare('SELECT id, user_id FROM documents WHERE id = ?').get(docId);
  if (!doc) {
    return res.status(404).json({ error: 'Document not found.' });
  }
  if (doc.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Built-in curriculum documents cannot be deleted.' });
  }
  db.prepare('DELETE FROM documents WHERE id = ?').run(docId);
  res.json({ deleted: true });
});

export default router;

