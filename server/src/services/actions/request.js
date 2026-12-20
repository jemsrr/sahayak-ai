// Pure helpers that turn an action's definition + the customer's details into an HTTP request,
// and the API's answer into what the AI is allowed to see. No network, no database.

export const PLACEHOLDER = /\{\{\s*([A-Za-z]\w*)\s*\}\}/g;
const MAX_INPUT_CHARS = 500;
const MAX_RESULT_CHARS = 6000;

export const sendsBody = (method) => method === 'POST' || method === 'PUT' || method === 'PATCH';

/** Names used as {{placeholders}} in a URL. */
export const placeholdersIn = (url) => [...new Set([...url.matchAll(PLACEHOLDER)].map((m) => m[1]))];

/** "order_number" / "orderNumber" → "Order number" */
export function humanize(name) {
  const words = name.replace(/_+/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function readValue(type, raw) {
  if (type === 'number') {
    const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[\s,]/g, ''));
    return Number.isFinite(n) ? { value: n } : { error: 'must be a number' };
  }
  if (type === 'boolean') {
    if (typeof raw === 'boolean') return { value: raw };
    if (/^(true|yes)$/i.test(String(raw).trim())) return { value: true };
    return /^(false|no)$/i.test(String(raw).trim()) ? { value: false } : { error: 'must be yes or no' };
  }
  const text = String(raw).trim();
  if (text.length > MAX_INPUT_CHARS) return { error: 'is too long' };
  if (type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return { error: 'must be a valid email address' };
  return { value: text };
}

/**
 * Checks the values the AI passed for an action. Anything the action doesn't define is dropped.
 * @returns {{ values: Record<string, string|number|boolean>, problems: string[] }}
 */
export function readInputs(inputs, args) {
  const values = {};
  const problems = [];
  for (const { name, type, required } of inputs) {
    const raw = args && typeof args === 'object' && Object.hasOwn(args, name) ? args[name] : undefined;
    if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) {
      if (required) problems.push(`${humanize(name)} is missing.`);
      continue;
    }
    if (typeof raw === 'object') {
      problems.push(`${humanize(name)} must be a single value.`);
      continue;
    }
    const { value, error } = readValue(type, raw);
    if (error) problems.push(`${humanize(name)} ${error}.`);
    else values[name] = value;
  }
  return { values, problems };
}

/**
 * Fills the {{placeholders}} in the URL. Inputs that aren't in the URL go into the JSON body
 * (POST, PUT, PATCH) or the query string (GET, DELETE).
 */
export function buildRequest({ method, url: template }, values) {
  const inUrl = new Set(placeholdersIn(template));
  const href = template.replace(PLACEHOLDER, (_, name) => encodeURIComponent(values[name] ?? ''));
  // A value such as ".." would climb to a different path on the API once the URL is normalised.
  const path = href.replace(/^[a-z]+:\/\/[^/?#]*/i, '').split(/[?#]/)[0];
  if (path.split('/').some((segment) => /^(\.|%2e){1,2}$/i.test(segment))) throw new Error('The URL contains an invalid path.');

  const url = new URL(href);
  url.hash = '';
  const rest = Object.entries(values).filter(([name]) => !inUrl.has(name));
  if (sendsBody(method)) return { url, body: JSON.stringify(Object.fromEntries(rest)) };
  for (const [name, value] of rest) url.searchParams.append(name, String(value));
  return { url, body: undefined };
}

function fieldTree(paths) {
  const root = Object.create(null);
  for (const path of paths) {
    const keys = path.split('.');
    let node = root;
    for (const [i, key] of keys.entries()) {
      if (node[key] === true) break; // the whole parent is already allowed
      if (i === keys.length - 1) node[key] = true;
      else node = node[key] ??= Object.create(null);
    }
  }
  return root;
}

function pick(value, tree) {
  if (tree === true) return value;
  if (Array.isArray(value)) return value.map((item) => pick(item, tree)).filter((item) => item !== undefined);
  if (!value || typeof value !== 'object') return undefined;
  const out = {};
  for (const [key, subtree] of Object.entries(tree)) {
    const picked = Object.hasOwn(value, key) ? pick(value[key], subtree) : undefined;
    if (picked !== undefined) out[key] = picked;
  }
  return out;
}

/** Keeps only the allowed dot paths. Lists are followed: "items.name" keeps the name of every item. */
export const pickFields = (data, paths) => (paths?.length ? (pick(data, fieldTree(paths)) ?? {}) : data);

const clip = (text, max) => (text.length > max ? `${text.slice(0, max)}… (shortened)` : text);

/** The API's answer as the text the AI receives. */
export function resultText(data, paths) {
  const picked = typeof data === 'string' && paths?.length ? {} : pickFields(data, paths);
  return clip(typeof picked === 'string' ? picked : JSON.stringify(picked), MAX_RESULT_CHARS);
}

/** A short reason from an error response ({ error | message | detail }), e.g. "Order not found". */
export function errorReason(data) {
  const reason = [data?.error?.message, data?.error, data?.message, data?.detail].find((v) => typeof v === 'string' && v.trim());
  return reason ? clip(reason.trim(), 300) : '';
}
