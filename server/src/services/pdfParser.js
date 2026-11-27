import pdfParse from 'pdf-parse/lib/pdf-parse.js';

/**
 * Extract clean text from an uploaded PDF buffer or plain text file.
 */
export async function extractDocumentText(file) {
  if (!file) {
    throw new Error('No file uploaded');
  }

  const isPdf =
    file.mimetype === 'application/pdf' ||
    (file.originalname && file.originalname.toLowerCase().endsWith('.pdf'));

  let rawText = '';
  if (isPdf) {
    const parsed = await pdfParse(file.buffer);
    rawText = parsed.text || '';
  } else {
    rawText = file.buffer.toString('utf8');
  }

  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned) {
    throw new Error('Could not extract readable text from the uploaded file.');
  }

  return cleaned;
}

