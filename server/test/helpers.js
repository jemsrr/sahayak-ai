// Test helpers: deterministic env + fake fetch responses (no network, no database).
process.env.ENCRYPTION_KEY ||= 'a'.repeat(64);
process.env.JWT_SECRET ||= 'test-secret';

/** Builds a streaming SSE Response, split into tiny chunks to exercise buffering (incl. multi-byte chars). */
export function sseResponse(events, { status = 200 } = {}) {
  const body = events
    .map((e) => (typeof e === 'string' ? e : `${e.event ? `event: ${e.event}\n` : ''}data: ${JSON.stringify(e.data)}\n\n`))
    .join('');
  const bytes = new TextEncoder().encode(body);
  const stream = new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
      controller.close();
    },
  });
  return new Response(stream, { status, headers: { 'content-type': 'text/event-stream' } });
}

export const jsonResponse = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });

/** Replaces global fetch; returns the list of captured calls. */
export function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const call = { url: String(url), init, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    return handler(call, calls.length);
  };
  return calls;
}
