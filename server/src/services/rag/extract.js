// Turns uploaded files and web pages into plain text for the knowledge base.
import path from 'node:path';
import * as cheerio from 'cheerio';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { badRequest } from '../../utils/httpError.js';
import { assertPublicHost } from '../../utils/network.js';
import { cleanText } from './chunker.js';

const MAX_TEXT_CHARS = 2_000_000;
const MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024;
const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.csv', '.json', '.log']);
const HTML_EXTENSIONS = new Set(['.html', '.htm']);
export const SUPPORTED_EXTENSIONS = ['.pdf', '.docx', ...TEXT_EXTENSIONS, ...HTML_EXTENSIONS];

function finalize(text) {
  const clean = cleanText(text).slice(0, MAX_TEXT_CHARS);
  if (clean.length < 20) throw badRequest('No readable text was found. (Scanned/image-only PDFs are not supported yet.)');
  return clean;
}

async function pdfToText(buffer) {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    // Drop the "-- 1 of 3 --" page markers pdf-parse inserts between pages.
    return result.text.replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gim, '');
  } finally {
    await parser.destroy();
  }
}

export function htmlToText(html) {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim() || $('h1').first().text().trim();
  $('script, style, noscript, svg, iframe, template, form, nav, footer, header, aside, [aria-hidden="true"]').remove();
  $('li').each((_, el) => {
    $(el).prepend('• ');
  });
  $('br').replaceWith('\n');
  $('p, div, li, h1, h2, h3, h4, h5, h6, tr, section, article, blockquote, pre, dt, dd, table').each((_, el) => {
    $(el).prepend('\n').append('\n');
  });
  const root = $('main').length ? $('main') : $('article').length ? $('article') : $('body');
  return { title, text: root.text() };
}

export async function extractFromFile(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  let text;
  if (ext === '.pdf') text = await pdfToText(file.buffer);
  else if (ext === '.docx') text = (await mammoth.extractRawText({ buffer: file.buffer })).value;
  else if (HTML_EXTENSIONS.has(ext)) text = htmlToText(file.buffer.toString('utf8')).text;
  else if (TEXT_EXTENSIONS.has(ext)) text = file.buffer.toString('utf8');
  else throw badRequest(`Unsupported file type "${ext || 'unknown'}". Supported: ${SUPPORTED_EXTENSIONS.join(', ')}`);
  return { text: finalize(text) };
}

// --- URL import (with SSRF protection: never fetch private / internal addresses) ---

export async function extractFromUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw badRequest('Please enter a valid URL, e.g. https://example.com/faq');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw badRequest('Only http(s) URLs are supported.');

  let res;
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    await assertPublicHost(url.hostname); // re-checked on every redirect hop
    try {
      res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
        headers: { 'User-Agent': 'SahayakBot/1.0 (knowledge import)', Accept: 'text/html,text/plain;q=0.9,application/pdf;q=0.8' },
      });
    } catch {
      throw badRequest('Could not download that page (timed out or refused the connection).');
    }
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }
    break;
  }
  if (!res.ok) throw badRequest(`The page returned HTTP ${res.status}.`);
  if (Number(res.headers.get('content-length') || 0) > MAX_DOWNLOAD_BYTES) throw badRequest('That page is too large (max 5 MB).');

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_DOWNLOAD_BYTES) throw badRequest('That page is too large (max 5 MB).');

  const type = (res.headers.get('content-type') || '').toLowerCase();
  const fallbackTitle = `${url.hostname}${url.pathname === '/' ? '' : url.pathname}`;
  if (type.includes('application/pdf')) return { title: fallbackTitle, text: finalize(await pdfToText(buffer)), finalUrl: url.href };
  if (type.includes('html') || type.includes('xml')) {
    const { title, text } = htmlToText(buffer.toString('utf8'));
    return { title: (title || fallbackTitle).slice(0, 200), text: finalize(text), finalUrl: url.href };
  }
  if (type.startsWith('text/')) return { title: fallbackTitle, text: finalize(buffer.toString('utf8')), finalUrl: url.href };
  throw badRequest(`Unsupported content type "${type || 'unknown'}".`);
}
