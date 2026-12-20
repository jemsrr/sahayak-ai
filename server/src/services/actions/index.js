// AI actions: lets the bot do things through the business's own API (check an order, cancel it…).
//
//   action definition → tool for the chat model → validated inputs → one HTTP request → filtered result
//
// Rules that hold whatever the model says:
// - the model only picks the action and its input values. The host, path, method and secrets are fixed;
// - an action marked "ask first" runs only after the visitor presses Confirm (see widget.routes.js);
// - a request is sent once and never retried, because it may change something.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { env } from '../../config/env.js';
import { decryptSecret } from '../../utils/crypto.js';
import { isPrivateAddress, publicLookup } from '../../utils/network.js';
import { buildRequest, errorReason, humanize, resultText } from './request.js';

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 512 * 1024;

const SCHEMA_TYPES = { text: 'string', email: 'string', number: 'number', boolean: 'boolean' };

/** Actions → `[{ name, action, tool }]`: one tool definition per action, each with a unique name. */
export function buildActionTools(actions, reservedNames = []) {
  const taken = new Set(reservedNames);
  return actions.map((action) => {
    const slug = action.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
    const base = /^[a-z]/.test(slug) ? slug : `action_${slug}`.replace(/_+$/, '');
    let name = base;
    for (let n = 2; taken.has(name); n += 1) name = `${base}_${n}`;
    taken.add(name);

    const properties = Object.fromEntries(
      action.inputs.map((input) => [
        input.name,
        { type: SCHEMA_TYPES[input.type] || 'string', description: input.description || (input.type === 'email' ? 'Email address' : humanize(input.name)) },
      ]),
    );
    const description = action.requireConfirmation
      ? `${action.description} (Calling this shows the customer a Confirm button; it only runs after they press it. Call it as soon as you have the details, without asking for confirmation yourself.)`
      : action.description;
    const required = action.inputs.filter((i) => i.required).map((i) => i.name);
    return { name, action, tool: { name, description, parameters: { type: 'object', properties, ...(required.length && { required }) } } };
  });
}

/** Sends one request. Redirects are not followed, so secret headers never reach another host. */
function send({ url, method, headers, body }) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // publicLookup isn't called for plain IP addresses, so check those here.
    if (!env.allowPrivateUrls && net.isIP(host) && isPrivateAddress(host)) {
      reject(Object.assign(new Error('Private network address'), { code: 'EPRIVATE' }));
      return;
    }
    const req = (url.protocol === 'https:' ? https : http).request(
      url,
      { method, headers, signal: AbortSignal.timeout(TIMEOUT_MS), ...(!env.allowPrivateUrls && { lookup: publicLookup }) },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) req.destroy(Object.assign(new Error('Response too large'), { code: 'ETOOLARGE' }));
          else chunks.push(chunk);
        });
        res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

function parseBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// The request never left this server, so nothing can have changed on the other side.
const NEVER_SENT = {
  EPRIVATE: 'The address is on a private network.',
  ENOTFOUND: 'The address could not be found.',
  EAI_AGAIN: 'The address could not be looked up.',
  ECONNREFUSED: 'The API refused the connection.',
};

/**
 * Runs an action.
 * @returns {Promise<{ state: 'ok'|'failed'|'unknown', httpStatus?: number, result: string, error?: string, durationMs: number, raw?: string }>}
 *   `result` is what the AI sees, `error` explains a failure to the team, and `raw` is the API's full
 *   answer (only used by the dashboard's Test button).
 *   "unknown" = the request was sent but no usable answer came back, so it may or may not have worked.
 */
export async function runAction(action, values) {
  const startedAt = Date.now();
  const finish = (outcome) => ({ durationMs: Date.now() - startedAt, ...outcome });
  const isRead = action.method === 'GET';

  let request;
  try {
    request = buildRequest(action, values);
    const headers = { Accept: 'application/json', 'User-Agent': 'SahayakBot/1.0 (AI action)' };
    if (request.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(request.body);
    }
    for (const h of action.headers) headers[h.name] = decryptSecret(h.value);
    request.headers = headers;
  } catch (err) {
    return finish({ state: 'failed', error: err.message, result: 'The request could not be prepared.' });
  }

  let response;
  try {
    response = await send({ ...request, method: action.method });
  } catch (err) {
    const error = NEVER_SENT[err.code] || (err.name === 'AbortError' || err.name === 'TimeoutError' ? `The API did not answer within ${TIMEOUT_MS / 1000} seconds.` : err.message);
    if (isRead || NEVER_SENT[err.code]) return finish({ state: 'failed', error, result: 'The system could not be reached right now.' });
    return finish({ state: 'unknown', error, result: 'No answer came back, so it is not certain whether this was done.' });
  }

  const { status } = response;
  const data = parseBody(response.text);
  const raw = response.text.slice(0, 20_000);
  if (status >= 200 && status < 300) {
    return finish({ state: 'ok', httpStatus: status, raw, result: response.text.trim() ? resultText(data, action.responseFields) : 'Done.' });
  }
  if (status >= 300 && status < 400) {
    return finish({ state: 'failed', httpStatus: status, raw, error: 'The API redirected to another address. Use the final URL.', result: 'The system could not be reached right now.' });
  }
  const reason = errorReason(data);
  if (status >= 500) {
    const error = `The API returned an error (HTTP ${status})${reason ? `: ${reason}` : '.'}`;
    return isRead
      ? finish({ state: 'failed', httpStatus: status, raw, error, result: 'The system had a problem and could not answer.' })
      : finish({ state: 'unknown', httpStatus: status, raw, error, result: 'The system had a problem, so it is not certain whether this was done.' });
  }
  // 4xx: the API said no, often with a reason the customer needs ("already shipped").
  return finish({
    state: 'failed',
    httpStatus: status,
    raw,
    error: `The API refused the request (HTTP ${status})${reason ? `: ${reason}` : '.'}`,
    result: status === 401 || status === 403 || !reason ? 'The request was refused.' : reason,
  });
}

/** What the chat model is told about a run. */
export const runForModel = ({ state, result }) =>
  ({
    ok: { status: 'success', result },
    failed: { status: 'failed', reason: result, note: 'This was NOT done. Say so plainly.' },
    unknown: { status: 'unknown', reason: result, note: 'Do not say that it worked or that it failed. Say the team needs to check.' },
  })[state];

/** The visitor's details as label/value pairs, in the order the action defines them. */
export const describeInputs = (action, values) =>
  action.inputs
    .filter((i) => values[i.name] !== undefined)
    .map((i) => ({ label: humanize(i.name), value: typeof values[i.name] === 'boolean' ? (values[i.name] ? 'Yes' : 'No') : String(values[i.name]) }));
