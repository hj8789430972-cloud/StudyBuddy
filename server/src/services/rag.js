import { getDb } from '../db/database.js';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by',
  'for', 'from', 'in', 'into', 'of', 'on', 'to', 'with', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
  'should', 'could', 'can', 'may', 'might', 'this', 'that', 'these', 'those', 'it',
  'its', 'they', 'their', 'them', 'we', 'our', 'you', 'your', 'he', 'she', 'his', 'her',
  'what', 'which', 'who', 'whom', 'how', 'why', 'where', 'as', 'about', 'than', 'also',
  'explain', 'define', 'describe', 'tell', 'me', 'please', 'study', 'question'
]);

const DENSE_DIM = 192;

/**
 * Tokenize text into normalized content words.
 */
export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9+\-^=*/.\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[.\-]+|[.\-]+$/g, ''))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function fnv1aHash(str, seed = 2166136261) {
  let hash = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

/**
 * Build a deterministic hybrid embedding representation:
 * - dense: 192-dim signed feature-hashed vector over word unigrams, bigrams, and char trigrams
 * - terms: normalized term-frequency map for exact lexical/IDF matching
 */
export function computeHybridEmbedding(text) {
  const tokens = tokenize(text);
  const dense = new Array(DENSE_DIM).fill(0);
  const termCounts = {};

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    termCounts[tok] = (termCounts[tok] || 0) + 1;

    // Word unigram contribution (weight 1.0)
    const idx1 = fnv1aHash(tok, 17) % DENSE_DIM;
    const sign1 = fnv1aHash(tok, 31) % 2 === 0 ? 1 : -1;
    dense[idx1] += sign1 * 1.0;

    // Word bigram contribution (weight 0.7)
    if (i + 1 < tokens.length) {
      const bigram = `${tok}_${tokens[i + 1]}`;
      const idx2 = fnv1aHash(bigram, 53) % DENSE_DIM;
      const sign2 = fnv1aHash(bigram, 71) % 2 === 0 ? 1 : -1;
      dense[idx2] += sign2 * 0.7;
    }

    // Character trigrams for morphological robustness (weight 0.35)
    if (tok.length >= 4) {
      for (let c = 0; c <= tok.length - 3; c++) {
        const tri = tok.slice(c, c + 3);
        const idx3 = fnv1aHash(tri, 97) % DENSE_DIM;
        const sign3 = fnv1aHash(tri, 113) % 2 === 0 ? 1 : -1;
        dense[idx3] += sign3 * 0.35;
      }
    }
  }

  // L2-normalize dense vector
  let norm = 0;
  for (let i = 0; i < DENSE_DIM; i++) {
    norm += dense[i] * dense[i];
  }
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < DENSE_DIM; i++) {
      dense[i] = Number((dense[i] / norm).toFixed(6));
    }
  }

  // L2-normalize term frequency map
  const terms = {};
  let termNorm = 0;
  for (const [k, count] of Object.entries(termCounts)) {
    const tf = 1 + Math.log(count);
    terms[k] = tf;
    termNorm += tf * tf;
  }
  termNorm = Math.sqrt(termNorm);
  if (termNorm > 0) {
    for (const k of Object.keys(terms)) {
      terms[k] = Number((terms[k] / termNorm).toFixed(6));
    }
  }

  return { dense, terms, tokenCount: tokens.length };
}

/**
 * Split document content into overlapping semantic chunks (~550 chars, sentence-aware).
 */
export function chunkText(content, maxChars = 600, overlapChars = 100) {
  const normalized = String(content || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];
  let buffer = '';

  const flushBuffer = () => {
    const trimmed = buffer.trim();
    if (trimmed) {
      chunks.push(trimmed);
    }
  };

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      // Split long paragraph by sentences
      const sentences = para.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [para];
      for (const sent of sentences) {
        if ((buffer + ' ' + sent).trim().length > maxChars && buffer.trim()) {
          flushBuffer();
          const tail = buffer.slice(Math.max(0, buffer.length - overlapChars)).trim();
          buffer = (tail ? tail + ' ' : '') + sent.trim();
        } else {
          buffer = (buffer ? buffer + ' ' : '') + sent.trim();
        }
      }
    } else if ((buffer + '\n\n' + para).trim().length > maxChars && buffer.trim()) {
      flushBuffer();
      const tail = buffer.slice(Math.max(0, buffer.length - overlapChars)).trim();
      buffer = (tail ? tail + '\n\n' : '') + para;
    } else {
      buffer = (buffer ? buffer + '\n\n' : '') + para;
    }
  }
  flushBuffer();

  return chunks;
}

/**
 * Index a document and its chunks into SQLite.
 */
export function indexDocument({
  userId = null,
  title,
  subject,
  topic,
  sourceType,
  sourceReference,
  license = 'user_provided',
  content
}) {
  const db = getDb();
  const now = new Date().toISOString();
  const chunks = chunkText(content);

  const insertDoc = db.prepare(`
    INSERT INTO documents (user_id, title, subject, topic, source_type, source_reference, license, content, chunk_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const docResult = insertDoc.run(
    userId,
    title,
    subject || 'General',
    topic || 'General',
    sourceType,
    sourceReference,
    license,
    content,
    chunks.length,
    now
  );

  const documentId = Number(docResult.lastInsertRowid);
  const insertChunk = db.prepare(`
    INSERT INTO document_chunks (document_id, chunk_index, chunk_text, embedding_json, token_count)
    VALUES (?, ?, ?, ?, ?)
  `);

  chunks.forEach((chunk, idx) => {
    const emb = computeHybridEmbedding(`${title} ${subject} ${topic} ${chunk}`);
    insertChunk.run(
      documentId,
      idx,
      chunk,
      JSON.stringify({ dense: emb.dense, terms: emb.terms }),
      emb.tokenCount
    );
  });

  return { documentId, chunkCount: chunks.length };
}

function cosineDense(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length && i < b.length; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

function cosineSparse(termsA, termsB, idfMap) {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const [k, w] of Object.entries(termsA)) {
    const idf = idfMap[k] || 1.0;
    const weighted = w * idf;
    normA += weighted * weighted;
    if (termsB[k]) {
      dot += weighted * (termsB[k] * idf);
    }
  }
  for (const [k, w] of Object.entries(termsB)) {
    const idf = idfMap[k] || 1.0;
    const weighted = w * idf;
    normB += weighted * weighted;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Retrieve top-K relevant chunks for a user (their uploaded docs + shared curated KB).
 * Returns { results, maxScore, insufficientEvidence }.
 */
export function retrieveRelevantChunks({ userId, query, topK = 4, minScoreThreshold = 0.14 }) {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      dc.id AS chunk_id,
      dc.document_id,
      dc.chunk_index,
      dc.chunk_text,
      dc.embedding_json,
      d.title,
      d.subject,
      d.topic,
      d.source_type,
      d.source_reference,
      d.license
    FROM document_chunks dc
    JOIN documents d ON d.id = dc.document_id
    WHERE d.user_id IS NULL OR d.user_id = ?
  `).all(userId);

  if (!rows.length) {
    return { results: [], maxScore: 0, insufficientEvidence: true };
  }

  const queryEmb = computeHybridEmbedding(query);
  const queryTerms = Object.keys(queryEmb.terms);

  // Compute corpus IDF for query terms across available chunks
  const df = {};
  const parsedEmbeddings = rows.map((r) => {
    const emb = JSON.parse(r.embedding_json);
    for (const qt of queryTerms) {
      if (emb.terms && emb.terms[qt]) {
        df[qt] = (df[qt] || 0) + 1;
      }
    }
    return emb;
  });

  const N = rows.length;
  const idfMap = {};
  for (const qt of queryTerms) {
    idfMap[qt] = Math.log((N + 1) / ((df[qt] || 0) + 1)) + 1.0;
  }

  const scored = rows.map((r, idx) => {
    const emb = parsedEmbeddings[idx];
    const denseSim = Math.max(0, cosineDense(queryEmb.dense, emb.dense || []));
    const lexicalSim = cosineSparse(queryEmb.terms, emb.terms || {}, idfMap);
    // Hybrid score: 65% IDF-weighted lexical cosine + 35% dense hashed embedding cosine
    const score = Number((0.65 * lexicalSim + 0.35 * denseSim).toFixed(4));
    return {
      chunkId: r.chunk_id,
      documentId: r.document_id,
      chunkIndex: r.chunk_index,
      title: r.title,
      subject: r.subject,
      topic: r.topic,
      sourceType: r.source_type,
      sourceReference: r.source_reference,
      license: r.license,
      excerpt: r.chunk_text,
      score,
      lexicalSim: Number(lexicalSim.toFixed(4)),
      denseSim: Number(denseSim.toFixed(4))
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const topResults = scored.slice(0, topK).filter((r) => r.score > 0.04);
  const maxScore = topResults[0]?.score || 0;
  const insufficientEvidence = maxScore < minScoreThreshold;

  return {
    results: insufficientEvidence ? [] : topResults,
    candidateResults: topResults,
    maxScore,
    insufficientEvidence
  };
}

