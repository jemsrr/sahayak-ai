// Shared helpers for the AI-assist features (agent copilot, conversation insights, knowledge gaps,
// suggested questions). They all use the workspace's configured chat model, so switching provider in
// Settings → AI Providers switches these features too.
import { isRetryable, withRetry } from '../ai/http.js';
import { AIError, getChatRuntime } from '../ai/index.js';

/**
 * Pulls the first JSON object or array out of a model reply. Models sometimes wrap JSON in
 * ```json fences or add a sentence around it, so a plain JSON.parse is too strict.
 */
export function parseJSONLoose(text) {
  if (typeof text !== 'string') return null;
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const candidates = [
    [cleaned.indexOf('{'), cleaned.lastIndexOf('}')],
    [cleaned.indexOf('['), cleaned.lastIndexOf(']')],
  ]
    .filter(([start, end]) => start !== -1 && end > start)
    .sort((a, b) => a[0] - b[0]); // whichever bracket opens first is the outer value
  for (const [start, end] of candidates) {
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

/** Removes quotes or a "Reply:" label some models put around a drafted message. */
export function cleanDraft(text) {
  let out = String(text || '').trim();
  out = out.replace(/^(?:reply|draft|response|answer)\s*:\s*/i, '');
  const quoted = out.match(/^["“'](.*)["”']$/s);
  if (quoted) out = quoted[1].trim();
  return out;
}

const SPEAKERS = { visitor: 'Customer', ai: 'AI assistant' };

/**
 * Stored messages → a plain-text transcript for analysis prompts. System notes and error notices are
 * skipped; when it's too long, the most recent lines win.
 */
export function formatTranscript(messages, { maxMessages = 40, maxChars = 12_000 } = {}) {
  const lines = messages
    .filter((m) => (m.role === 'visitor' || m.role === 'ai' || m.role === 'agent') && !m.isError && m.content)
    .slice(-maxMessages)
    .map((m) => {
      const speaker = m.role === 'agent' ? `Agent (${m.agent?.name || 'team'})` : SPEAKERS[m.role];
      return `${speaker}: ${m.content.replace(/\s+/g, ' ').trim()}`;
    });
  const kept = [];
  let total = 0;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    total += lines[i].length + 1;
    if (total > maxChars && kept.length) break;
    kept.unshift(lines[i].slice(0, maxChars));
  }
  return kept.join('\n');
}

// Interactive features shouldn't hang for a minute on a rate limit: retry once, and only quickly.
const quickRetry = (err) => isRetryable(err) && (err.retryAfterMs ?? 0) <= 8000;

/** One completion with the workspace's chat model. Returns the trimmed text. */
export async function complete(org, { system, messages }) {
  const runtime = getChatRuntime(org);
  const result = await withRetry(() => runtime.chat({ system, messages, startWithinMs: 20_000 }), { retries: 1, baseDelayMs: 1000, shouldRetry: quickRetry });
  return (result.text || '').trim();
}

/** Asks for a JSON reply. If it can't be parsed, asks once more with a stricter reminder. */
export async function completeJSON(org, { system, prompt }) {
  const messages = [{ role: 'user', content: prompt }];
  const first = await complete(org, { system, messages });
  const parsed = parseJSONLoose(first);
  if (parsed) return parsed;

  const second = await complete(org, {
    system,
    messages: [
      ...messages,
      { role: 'assistant', content: first || '(empty reply)' },
      { role: 'user', content: 'That was not valid JSON. Reply again with only the JSON object and nothing else.' },
    ],
  });
  const retried = parseJSONLoose(second);
  if (retried) return retried;
  throw new AIError('The AI model replied in an unexpected format. Please try again.', { code: 'bad_response' });
}
