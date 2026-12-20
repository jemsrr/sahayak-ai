// Splits long text into overlapping chunks that respect paragraph and sentence
// boundaries where possible — better retrieval than fixed-size slicing.

export function cleanText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitSentences(paragraph) {
  const parts = paragraph.match(/[^.!?\n]+(?:[.!?]+|$)|\n/g) || [paragraph];
  return parts.map((s) => s.trim()).filter(Boolean);
}

function hardSplit(text, size, overlap) {
  const out = [];
  const step = Math.max(1, size - overlap);
  for (let i = 0; i < text.length; i += step) {
    out.push(text.slice(i, i + size));
    if (i + size >= text.length) break;
  }
  return out;
}

/** Last ~`overlap` characters of a chunk, starting on a word boundary. */
function tail(text, overlap) {
  if (overlap <= 0 || text.length <= overlap) return overlap > 0 ? text : '';
  const slice = text.slice(-overlap);
  const space = slice.indexOf(' ');
  return space === -1 ? slice : slice.slice(space + 1);
}

/**
 * @param {string} text
 * @param {{chunkSize?: number, overlap?: number}} [options]
 * @returns {string[]}
 */
export function chunkText(text, { chunkSize = 1200, overlap = 200 } = {}) {
  const clean = cleanText(text);
  if (!clean) return [];

  // 1) Break into pieces no longer than chunkSize, remembering how each joins the previous one.
  const pieces = [];
  for (const paragraph of clean.split(/\n\n+/)) {
    if (paragraph.length <= chunkSize) {
      pieces.push({ text: paragraph, sep: '\n\n' });
      continue;
    }
    splitSentences(paragraph).forEach((sentence, i) => {
      const sep = i === 0 ? '\n\n' : ' ';
      if (sentence.length <= chunkSize) pieces.push({ text: sentence, sep });
      else hardSplit(sentence, chunkSize, overlap).forEach((part, j) => pieces.push({ text: part, sep: j === 0 ? sep : ' ' }));
    });
  }

  // 2) Greedily pack pieces into chunks, carrying a small overlap between neighbours.
  const chunks = [];
  let current = '';
  for (const piece of pieces) {
    if (!current) {
      current = piece.text;
    } else if (current.length + piece.sep.length + piece.text.length <= chunkSize) {
      current += piece.sep + piece.text;
    } else {
      chunks.push(current);
      const carry = tail(current, overlap);
      current = carry && carry.length + 1 + piece.text.length <= chunkSize + overlap ? `${carry} ${piece.text}` : piece.text;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
