// End-to-end API test. Boots a mock LLM and the real API server against a throwaway MongoDB
// database, walks through the main product flows over HTTP, then cleans everything up.
//
//   npm run test:e2e                 needs MongoDB on 127.0.0.1:27017 (or set E2E_MONGODB_URL)
//   E2E_VERBOSE=1 npm run test:e2e   also prints the API server's logs
//
// No real AI provider is needed: every model call goes to ./mock-llm.js. One check saves a fake
// Gemini key, which makes a single request to Google to prove that a bad key fails gracefully.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { startMockLLM } from './mock-llm.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const verbose = Boolean(process.env.E2E_VERBOSE);
const dbName = `sahayak_e2e_${Date.now()}`;
const mongoUri = withDatabase(process.env.E2E_MONGODB_URL || 'mongodb://127.0.0.1:27017', dbName);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function withDatabase(base, name) {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function startApi(port) {
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: serverDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      MONGODB_URI: mongoUri,
      PUBLIC_SERVER_URL: `http://127.0.0.1:${port}`,
      CLIENT_URL: 'http://localhost:5173',
      SERVE_CLIENT: 'false',
      JWT_SECRET: randomBytes(32).toString('hex'),
      ENCRYPTION_KEY: randomBytes(32).toString('hex'),
      ALLOW_PRIVATE_AI_URLS: 'true', // the mock LLM lives on 127.0.0.1
      VECTOR_SEARCH: 'local',
      // Hermetic run: ignore platform fallback keys that may sit in server/.env
      GEMINI_API_KEY: '',
      OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: '',
      VOYAGE_API_KEY: '',
    },
  });
  let output = '';
  const capture = (stream, sink) =>
    stream.on('data', (data) => {
      output += data;
      if (verbose) sink.write(data);
    });
  capture(child.stdout, process.stdout);
  capture(child.stderr, process.stderr);

  const api = { child, logs: () => output };
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`API server exited during startup.\n${output}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return api;
    } catch {
      /* not listening yet */
    }
    await sleep(200);
  }
  child.kill();
  throw new Error(`API server did not become healthy within 20s (is MongoDB running at ${mongoUri}?).\n${output}`);
}

async function stopApi(api) {
  if (!api || api.child.exitCode !== null) return;
  const exited = new Promise((resolve) => api.child.once('exit', resolve));
  api.child.kill();
  await Promise.race([exited, sleep(5000)]);
}

async function dropDatabase() {
  try {
    const conn = await mongoose.createConnection(mongoUri, { serverSelectionTimeoutMS: 3000 }).asPromise();
    await conn.dropDatabase();
    await conn.close();
  } catch (err) {
    console.warn(`(could not drop test database ${dbName}: ${err.message})`);
  }
}

async function runChecks({ apiPort, mockUrl }) {
  const API = `http://127.0.0.1:${apiPort}/api`;
  let token = '';
  let passed = 0;
  const ok = (condition, label) => {
    if (!condition) throw new Error(`FAIL: ${label}`);
    passed += 1;
    console.log(`  ✓ ${label}`);
  };
  const section = (name) => console.log(`\n${name}`);

  async function call(urlPath, { method = 'GET', body, headers = {}, form, raw } = {}) {
    const h = { ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(API + urlPath, { method, headers: h, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    if (raw) return res;
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, data };
  }

  async function readSSE(res) {
    const text = await res.text();
    return text
      .split('\n\n')
      .filter(Boolean)
      .map((block) => ({
        event: block.match(/^event: (.*)$/m)?.[1],
        data: JSON.parse(block.match(/^data: (.*)$/m)?.[1] || 'null'),
      }));
  }

  section('auth');
  const email = `owner${Date.now()}@test.dev`;
  let r = await call('/auth/register', { method: 'POST', body: { name: 'Test Owner', email, password: 'password123', orgName: 'Acme Inc' } });
  ok(r.status === 201 && r.data.token, 'register returns a token');
  token = r.data.token;
  r = await call('/auth/register', { method: 'POST', body: { name: 'X', email, password: 'short', orgName: 'A' } });
  ok(r.status === 400, `validation rejects a bad registration (${r.data.error})`);
  r = await call('/auth/me');
  ok(r.data.user.email === email && r.data.org.name === 'Acme Inc', '/me returns user + workspace');

  section('AI provider settings');
  r = await call('/settings/ai');
  ok(r.data.chat.provider === 'gemini' && r.data.chat.model === 'gemini-flash-latest', 'new workspaces default to Gemini');
  ok(r.data.providers.length === 5, 'lists 5 providers');
  r = await call('/settings/ai/providers/gemini', { method: 'PUT', body: { apiKey: 'AIzaFAKEKEY1234567890' } });
  ok(r.data.providers.find((p) => p.id === 'gemini').maskedKey === 'AIza••••7890', 'Gemini key saved encrypted and returned masked');
  ok(r.data.verification?.ok === false, `fake key fails verification gracefully: ${r.data.verification?.message?.slice(0, 70)}`);
  r = await call('/settings/ai/providers/openai_compatible', { method: 'PUT', body: { baseUrl: `${mockUrl}/v1` } });
  ok(r.data.verification?.ok, `OpenAI-compatible provider verified: ${r.data.verification?.message}`);
  r = await call('/settings/ai/providers/openai_compatible/models');
  ok(r.data.models.some((m) => m.id === 'mock-embed' && m.embedding), 'live model list loads');
  r = await call('/settings/ai', {
    method: 'PUT',
    body: {
      chat: { provider: 'openai_compatible', model: 'mock-chat', temperature: 0.2 },
      embedding: { provider: 'openai_compatible', model: 'mock-embed', dimensions: null },
    },
  });
  ok(r.data.chat.model === 'mock-chat' && r.data.embedding.model === 'mock-embed', 'switching chat + embedding models is saved');
  r = await call('/settings/ai', { method: 'PUT', body: { embedding: { provider: 'anthropic', model: 'x' } } });
  ok(r.status === 400, `a chat-only provider is rejected for embeddings (${r.data.error})`);
  r = await call('/settings/ai/test', { method: 'POST', body: { kind: 'chat', provider: 'openai_compatible', model: 'mock-chat' } });
  ok(r.data.ok && r.data.reply.startsWith('Mock answer'), `chat model test works (${r.data.latencyMs} ms)`);
  r = await call('/settings/ai/test', { method: 'POST', body: { kind: 'embedding', provider: 'openai_compatible', model: 'mock-embed' } });
  ok(r.data.ok && r.data.dimensions === 64, 'embedding model test returns the vector size');
  r = await call('/settings/ai/test', { method: 'POST', body: { kind: 'chat', provider: 'anthropic', model: 'claude-opus-5-5' } });
  ok(r.data.ok === false && /No API key/.test(r.data.error), 'a missing API key is reported clearly');

  section('bots + knowledge (RAG ingestion)');
  r = await call('/bots', { method: 'POST', body: { name: 'Acme Helper' } });
  ok(r.status === 201, 'bot created');
  const bot = r.data.bot;
  r = await call(`/bots/${bot.id}`, { method: 'PATCH', body: { instructions: 'Always be nice.', brandColor: '#0ea5e9', allowedDomains: [] } });
  ok(r.data.bot.brandColor === '#0ea5e9', 'bot updated');
  r = await call(`/bots/${bot.id}`, { method: 'PATCH', body: { brandColor: 'blue' } });
  ok(r.status === 400, 'invalid brand colour rejected');
  r = await call(`/bots/${bot.id}/knowledge/text`, {
    method: 'POST',
    body: { title: 'Refund policy', content: 'Refunds are available within 30 days of purchase. Contact billing to request a refund of your order.' },
  });
  ok(r.status === 201 && r.data.source.status === 'pending', 'text source queued for indexing');
  const form = new FormData();
  form.append('file', new Blob(['Shipping takes 3 to 5 business days. Express shipping is available for an extra fee.'], { type: 'text/plain' }), 'શિપિંગ.txt');
  r = await call(`/bots/${bot.id}/knowledge/file`, { method: 'POST', form });
  ok(r.status === 201 && r.data.source.fileName === 'શિપિંગ.txt', `file upload keeps a UTF-8 (Gujarati) file name: ${r.data.source?.fileName}`);
  r = await call(`/bots/${bot.id}/knowledge/url`, { method: 'POST', body: { url: `http://127.0.0.1:${apiPort}/api/health` } });
  ok(r.status === 400, `URL import blocks private addresses (SSRF): ${r.data.error}`);
  for (let i = 0; i < 40; i += 1) {
    r = await call(`/bots/${bot.id}/knowledge`);
    if (r.data.sources.every((s) => s.status === 'ready' || s.status === 'failed')) break;
    await sleep(250);
  }
  ok(r.data.sources.every((s) => s.status === 'ready'), `sources indexed: ${r.data.sources.map((s) => `${s.title} → ${s.chunkCount} chunk(s)`).join(', ')}`);
  ok(r.data.staleCount === 0, 'no stale sources');

  section('website widget chat');
  token = ''; // visitors are anonymous
  r = await call(`/widget/bots/${bot.id}/config`);
  ok(r.data.bot.name === 'Acme Helper' && !('instructions' in r.data.bot), 'public widget config hides private fields');
  r = await call(`/widget/bots/${bot.id}/conversations`, { method: 'POST', body: { visitorId: 'v_test', pageUrl: 'https://acme.test/pricing' } });
  ok(r.status === 201 && r.data.token && r.data.messages.length === 1, 'conversation starts with the welcome message');
  ok(r.data.messages[0].isGreeting === true, 'welcome message is flagged as a greeting');
  const conversation = r.data.conversation;
  const visitor = { 'X-Conversation-Token': r.data.token };
  r = await call(`/widget/conversations/${conversation.id}/messages/${r.data.messages[0].id}/feedback`, { method: 'POST', body: { value: 'up' }, headers: visitor });
  ok(r.status === 404, 'the welcome message cannot be rated');

  let res = await call(`/widget/conversations/${conversation.id}/messages`, { method: 'POST', body: { content: 'How do refunds work?' }, headers: visitor, raw: true });
  ok(res.headers.get('content-type').includes('text/event-stream'), 'AI reply is streamed (SSE)');
  let events = await readSSE(res);
  const streamed = events.filter((e) => e.event === 'token');
  const done = events.find((e) => e.event === 'done');
  ok(events[0].event === 'message' && streamed.map((e) => e.data.text).join('').length > 5 && done, `streamed ${streamed.length} token events`);
  ok(/refund/i.test(done.data.message.content), `answer grounded in the refund document: "${done.data.message.content}"`);
  r = await call(`/widget/conversations/${conversation.id}/messages`, { method: 'POST', body: { content: 'hi' }, headers: { 'X-Conversation-Token': 'wrong' } });
  ok(r.status === 401, 'wrong conversation token rejected');
  r = await call(`/widget/conversations/${conversation.id}/messages/${done.data.message.id}/feedback`, { method: 'POST', body: { value: 'up' }, headers: visitor });
  ok(r.data.feedback === 'up', 'visitor feedback saved');

  res = await call(`/widget/conversations/${conversation.id}/messages`, { method: 'POST', body: { content: 'I want to talk to a human please' }, headers: visitor, raw: true });
  events = await readSSE(res);
  const handoff = events.find((e) => e.event === 'done');
  ok(handoff?.data.status === 'human', `AI called the handoff tool → status "human" ("${handoff?.data.message.content.slice(0, 45)}…")`);
  r = await call(`/widget/conversations/${conversation.id}/messages`, { method: 'POST', body: { content: 'Hello? anyone there' }, headers: visitor });
  ok(r.status === 200 && r.data.status === 'human', 'while a human is handling the chat, the AI stays quiet');
  r = await call(`/widget/conversations/${conversation.id}/contact`, { method: 'POST', body: { email: 'Visitor@Example.com' }, headers: visitor });
  ok(r.data.ok, 'visitor contact email saved');

  section('agent inbox');
  token = (await call('/auth/login', { method: 'POST', body: { email, password: 'password123' } })).data.token;
  ok(Boolean(token), 'login works');
  r = await call('/conversations/counts');
  ok(r.data.human === 1 && r.data.unread === 1, `inbox counts: ${JSON.stringify(r.data)}`);
  r = await call('/conversations?status=human');
  ok(r.data.conversations.length === 1 && r.data.conversations[0].visitorEmail === 'visitor@example.com', 'list filters by status');
  r = await call(`/conversations/${conversation.id}`);
  ok(r.data.messages.some((m) => m.role === 'system') && r.data.messages.some((m) => m.usage?.model === 'mock-chat'), 'transcript has the system note + model usage');
  ok(r.data.messages.find((m) => m.role === 'ai' && m.sources?.length)?.sources[0].title, 'AI messages store their knowledge sources');
  for (let i = 0; i < 25 && !r.data.conversation.insights; i += 1) {
    await sleep(200); // the summary is generated in the background right after the handoff
    r = await call(`/conversations/${conversation.id}`);
  }
  const insights = r.data.conversation.insights;
  ok(insights?.summary && insights.sentiment === 'frustrated', `handoff produced an AI summary: "${insights?.summary}" (${insights?.sentiment})`);
  r = await call(`/conversations/${conversation.id}/messages`, { method: 'POST', body: { content: 'Hi! I am here to help.' } });
  ok(r.status === 201 && r.data.message.agentName === 'Test Owner', 'agent reply sent');
  r = await call(`/conversations/${conversation.id}`);
  ok(r.data.conversation.insights.outdated === true, 'summary is flagged as outdated after new messages');
  r = await call(`/conversations/${conversation.id}`, { method: 'PATCH', body: { status: 'ai' } });
  ok(r.data.conversation.status === 'ai', 'chat handed back to the AI');
  r = await call(`/conversations/${conversation.id}`, { method: 'PATCH', body: { status: 'resolved' } });
  ok(r.data.conversation.status === 'resolved', 'chat resolved');

  section('AI assist: copilot, summaries, suggested questions, knowledge gaps');
  r = await call(`/conversations/${conversation.id}/assist/suggest`, { method: 'POST' });
  ok(r.status === 200 && r.data.text.startsWith('Mock draft:') && Array.isArray(r.data.sources), `copilot drafts a reply from knowledge: "${r.data.text?.slice(0, 60)}"`);
  r = await call(`/conversations/${conversation.id}/assist/polish`, { method: 'POST', body: { text: 'pls wait 2 days' } });
  ok(r.data.text === 'Polished: pls wait 2 days', 'copilot polishes the agent draft');
  r = await call(`/conversations/${conversation.id}/assist/polish`, { method: 'POST', body: { text: '  ' } });
  ok(r.status === 400, 'an empty draft is rejected');
  r = await call(`/conversations/${conversation.id}/insights`, { method: 'POST' });
  ok(r.data.conversation.insights.outdated === false, 'summary regenerated on demand');
  r = await call(`/bots/${bot.id}/insights/suggested-questions`, { method: 'POST' });
  ok(r.data.questions?.length >= 1, `widget questions suggested from knowledge: ${r.data.questions?.join(' | ')}`);

  r = await call(`/bots/${bot.id}/insights/gaps`);
  ok(r.data.report === null, 'no gap report before the first analysis');
  r = await call(`/bots/${bot.id}/insights/gaps`, { method: 'POST', body: { days: 5 } });
  ok(r.status === 400, 'invalid analysis window rejected');
  r = await call(`/bots/${bot.id}/insights/gaps`, { method: 'POST', body: { days: 30 } });
  const gaps = r.data.report?.gaps || [];
  ok(r.data.report?.analyzedQuestions >= 3 && gaps.length >= 2, `knowledge gaps found: ${gaps.map((g) => `"${g.question}" ×${g.count}`).join(', ')}`);
  const fromAgent = gaps.find((g) => g.draftAnswer);
  ok(fromAgent?.draftAnswer === 'Hi! I am here to help.', 'a human agent reply is proposed as the draft answer');
  r = await call(`/bots/${bot.id}/insights/gaps/${fromAgent.id}/answer`, {
    method: 'POST',
    body: { question: fromAgent.question, answer: 'Our team replies within 2 hours on working days.' },
  });
  ok(
    r.status === 201 && r.data.source.type === 'text' && r.data.report.gaps.find((g) => g.id === fromAgent.id).status === 'answered',
    'answering a gap adds it to the knowledge base',
  );
  const other = gaps.find((g) => g.id !== fromAgent.id);
  r = await call(`/bots/${bot.id}/insights/gaps/${other.id}/dismiss`, { method: 'POST' });
  ok(r.data.report.gaps.find((g) => g.id === other.id).status === 'dismissed', 'a gap can be dismissed');
  r = await call(`/bots/${bot.id}/insights/gaps`);
  ok(r.data.report.gaps.length === gaps.length, 'the report is saved with the bot');
  for (let i = 0; i < 40; i += 1) {
    r = await call(`/bots/${bot.id}/knowledge`);
    if (r.data.sources.every((s) => s.status === 'ready')) break;
    await sleep(250);
  }
  ok(r.data.sources.length === 3 && r.data.sources.every((s) => s.status === 'ready'), 'the answered gap is indexed like any other source');

  section('switching the embedding model');
  r = await call('/settings/ai', { method: 'PUT', body: { embedding: { provider: 'openai_compatible', model: 'mock-embed', dimensions: 128 } } });
  ok(r.data.staleSources === 3, `changing the embedding config marks ${r.data.staleSources} sources as stale`);
  r = await call('/settings/ai/reindex', { method: 'POST' });
  ok(r.data.queued === 3, 'one-click re-index queues them');

  section('analytics');
  r = await call('/analytics/overview?days=7&tz=Asia/Kolkata');
  ok(r.data.totals.conversations === 1 && r.data.totals.handoffs === 1 && r.data.daily.length === 7, `overview totals: ${JSON.stringify(r.data.totals)}`);
  ok(r.data.totals.aiMessages === 2, 'AI message count excludes the welcome message');
  ok(r.data.setup.hasBot && r.data.setup.hasKnowledge && r.data.setup.hasConversation, 'setup checklist computed');

  // Runs after the analytics checks because a preview chat adds to the message-level stats.
  section('knowledge gaps: a second analysis');
  r = await call(`/widget/bots/${bot.id}/conversations`, { method: 'POST', body: { visitorId: 'v_owner', preview: true } });
  const preview = { id: r.data.conversation.id, headers: { 'X-Conversation-Token': r.data.token } };
  res = await call(`/widget/conversations/${preview.id}/messages`, { method: 'POST', body: { content: 'Do you sell gift cards?' }, headers: preview.headers, raw: true });
  const previewReply = (await readSSE(res)).find((e) => e.event === 'done');
  const rated = await call(`/widget/conversations/${preview.id}/messages/${previewReply.data.message.id}/feedback`, {
    method: 'POST',
    body: { value: 'down' },
    headers: preview.headers,
  });
  r = await call(`/bots/${bot.id}/insights/gaps`, { method: 'POST', body: { days: 30 } });
  const handled = [...fromAgent.examples, ...other.examples];
  const again = r.data.report?.gaps || [];
  ok(
    rated.data?.feedback === 'down' &&
      r.status === 200 &&
      r.data.report.analyzedQuestions >= 1 &&
      !again.some((g) => g.examples.some((e) => handled.includes(e) || /gift cards/i.test(e))),
    `answered/dismissed questions and preview chats are left out (${r.data.report?.analyzedQuestions} questions analysed, ${again.length} open gaps)`,
  );

  return passed;
}

let mock;
let api;
try {
  mock = await startMockLLM();
  const apiPort = await freePort();
  api = await startApi(apiPort);
  console.log(`E2E: API on :${apiPort}, mock LLM at ${mock.url}, database ${dbName}`);
  const passed = await runChecks({ apiPort, mockUrl: mock.url });
  console.log(`\nAll ${passed} end-to-end checks passed.`);
} catch (err) {
  process.exitCode = 1;
  console.error(`\n${err.stack || err.message}`);
  if (api && !verbose) console.error(`\n--- API server output (last 40 lines) ---\n${api.logs().split('\n').slice(-40).join('\n')}`);
} finally {
  await stopApi(api);
  await mock?.close();
  await dropDatabase();
}
