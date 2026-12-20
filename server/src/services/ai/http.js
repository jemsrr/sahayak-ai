// Shared HTTP + streaming helpers for every AI provider adapter.
// We call provider REST APIs directly with fetch (no vendor SDKs), so switching
// providers never means swapping libraries — only the adapter changes.

const PROVIDER_LABELS = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  openai_compatible: 'OpenAI-compatible API',
  voyage: 'Voyage AI',
};

export const providerLabel = (provider) => PROVIDER_LABELS[provider] || provider || 'AI provider';

export class AIError extends Error {
  /**
   * @param {string} message
   * @param {{provider?: string, status?: number, code?: string, retryAfterMs?: number}} [info]
   * code: not_configured | auth | not_found | rate_limited | unavailable | timeout | network | bad_request | blocked | provider_error
   */
  constructor(message, { provider, status, code = 'provider_error', retryAfterMs } = {}) {
    super(message);
    this.name = 'AIError';
    this.provider = provider;
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

function codeForStatus(status) {
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status === 529 || status >= 500) return 'unavailable';
  return 'bad_request';
}

const truncate = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);

function parseRetryAfter(res, json) {
  const header = res.headers.get('retry-after');
  if (header && !Number.isNaN(Number(header))) return Number(header) * 1000;
  // Gemini puts RetryInfo inside error.details, e.g. { retryDelay: "31s" }
  const retryInfo = json?.error?.details?.find?.((d) => String(d['@type'] || '').includes('RetryInfo'));
  const seconds = parseFloat(retryInfo?.retryDelay);
  return Number.isFinite(seconds) ? seconds * 1000 : undefined;
}

/**
 * fetch() wrapper: JSON body, timeout, and normalised AIError on failure.
 * Returns the raw Response so callers can stream it.
 */
export async function request(url, { method = 'POST', headers = {}, body, signal, provider, timeoutMs = 90_000 } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combinedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json', ...headers } : headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: combinedSignal,
    });
  } catch (err) {
    if (err.name === 'TimeoutError') {
      throw new AIError(`${providerLabel(provider)} did not respond in time.`, { provider, code: 'timeout' });
    }
    if (err.name === 'AbortError') throw err;
    throw new AIError(`Could not reach ${providerLabel(provider)} (${err.cause?.code || err.message}).`, {
      provider,
      code: 'network',
    });
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let json = null;
    let message = text;
    try {
      json = JSON.parse(text);
      const e = Array.isArray(json) ? json[0]?.error : json.error;
      message = e?.message || json.message || json.detail || (typeof e === 'string' ? e : text);
    } catch {
      /* not JSON */
    }
    throw new AIError(`${providerLabel(provider)} error (${res.status}): ${truncate(String(message || res.statusText), 400)}`, {
      provider,
      status: res.status,
      code: codeForStatus(res.status),
      retryAfterMs: res.status === 429 ? parseRetryAfter(res, json) : undefined,
    });
  }
  return res;
}

export async function requestJSON(url, options) {
  const res = await request(url, options);
  return res.json();
}

/**
 * Minimal Server-Sent Events reader for fetch() responses.
 * Calls onEvent({ event, data }) for every complete event. Exceptions thrown
 * by onEvent propagate (used to surface mid-stream provider errors).
 */
export async function readSSE(res, onEvent) {
  const decoder = new TextDecoder();
  let buffer = '';
  let eventName = 'message';
  let dataLines = [];

  const dispatch = () => {
    if (dataLines.length) onEvent({ event: eventName, data: dataLines.join('\n') });
    eventName = 'message';
    dataLines = [];
  };

  const processLine = (rawLine) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') return dispatch();
    if (line.startsWith(':')) return; // comment / keep-alive
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') dataLines.push(value);
    else if (field === 'event') eventName = value;
  };

  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      processLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
    }
  }
  buffer += decoder.decode();
  if (buffer) processLine(buffer);
  dispatch();
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const isRetryable = (err) =>
  err instanceof AIError && ['rate_limited', 'unavailable', 'timeout', 'network'].includes(err.code);

/** Retries transient failures with exponential backoff (honours provider retry hints, capped at 60s). */
export async function withRetry(fn, { retries = 2, baseDelayMs = 1500, shouldRetry = isRetryable } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt >= retries || !shouldRetry(err)) throw err;
      const delay = Math.min(err.retryAfterMs ?? baseDelayMs * 2 ** attempt, 60_000);
      await sleep(delay);
    }
  }
}

export function safeJSONParse(text, fallback = {}) {
  if (!text) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function chunkArray(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
