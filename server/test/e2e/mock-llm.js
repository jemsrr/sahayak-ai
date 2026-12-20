// A tiny OpenAI-compatible LLM server for end-to-end tests and key-free local demos.
//
// - POST /v1/chat/completions  streams "Mock answer: <first line of the retrieved knowledge>",
//                              or calls the handoff_to_human tool when the visitor mentions "human",
//                              or one of the bot's AI actions when the visitor mentions an order
// - POST /v1/embeddings        deterministic 64-dim bag-of-words vectors (similar text → similar vectors)
// - GET  /v1/models            lists mock-chat and mock-embed
//
// Run it on its own with `npm run mock-llm -w server`, then add an "OpenAI-compatible" provider in
// the dashboard with base URL http://127.0.0.1:5099/v1 and models mock-chat / mock-embed.
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const DIM = 64;
const hash = (word) => [...word].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % DIM;

function embed(text) {
  const vector = new Array(DIM).fill(0);
  for (const word of String(text).toLowerCase().match(/[a-z]+/g) || []) vector[hash(word)] += 1;
  return vector;
}

const sse = (res, payload) => res.write(`data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`);
const delta = (d, finishReason = null) => ({ choices: [{ index: 0, delta: d, finish_reason: finishReason }] });

function streamToolCall(res, name, args) {
  const json = JSON.stringify(args);
  const middle = Math.ceil(json.length / 2);
  sse(res, delta({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name, arguments: '' } }] }));
  sse(res, delta({ tool_calls: [{ index: 0, function: { arguments: json.slice(0, middle) } }] }));
  sse(res, delta({ tool_calls: [{ index: 0, function: { arguments: json.slice(middle) } }] }));
  sse(res, delta({}, 'tool_calls'));
}

/** "Cancel order 1043, demo@example.com" → a call to the matching AI action, with whatever details were given. */
function chooseAction(tools, text) {
  if (!/\border\b/i.test(text)) return null;
  const actions = tools.map((t) => t.function).filter((f) => f.name !== 'handoff_to_human');
  const wantsCancel = /cancel/i.test(text);
  const action = actions.find((f) => f.name.includes('cancel') === wantsCancel);
  if (!action) return null;
  const args = {};
  for (const name of Object.keys(action.parameters?.properties || {})) {
    const value = name === 'email' ? text.match(/[^\s@,]+@[^\s@,]+\.\w+/)?.[0] : text.match(/\b\d{3,}\b/)?.[0];
    if (value) args[name] = value;
  }
  return { name: action.name, args };
}

const firstKnowledgeLine = (system) => {
  const marker = '<knowledge_base>';
  const knowledge = system.includes(marker) ? system.slice(system.lastIndexOf(marker) + marker.length) : '';
  return knowledge.split('\n').filter(Boolean)[1] || 'no knowledge';
};

// The AI-assist features (services/assist/*) are recognised by their system prompts.
function assistReply(system, user) {
  if (system.includes('write their next chat reply')) {
    return `Mock draft: ${firstKnowledgeLine(system).slice(0, 90)}`;
  }
  if (system.includes('editor for customer-support chat replies')) {
    return `Polished: ${user.split('Draft reply:\n').pop().trim()}`;
  }
  if (system.includes('You analyse customer-support chats')) {
    const firstCustomerLine = user.match(/^Customer: (.*)$/m)?.[1] || 'a question';
    const upset = /damaged|human|angry|broken|refund/i.test(user);
    return JSON.stringify({
      summary: `Customer asked: ${firstCustomerLine.slice(0, 120)}`,
      sentiment: upset ? 'frustrated' : 'neutral',
      topic: upset ? 'Needs a human' : 'General question',
      nextStep: upset ? 'Reply personally and resolve the issue.' : '',
    });
  }
  if (system.includes('find knowledge gaps')) {
    // Every item with a warning sign becomes its own gap; an agent's reply becomes the draft answer.
    const gaps = [];
    for (const block of user.split(/\n(?=\[\d+\] )/)) {
      const n = Number(block.match(/^\[(\d+)\]/)?.[1]);
      const question = block.match(/Customer: (.*)/)?.[1];
      if (!n || !question || !/Signals:|AI: \(no answer\)/.test(block)) continue;
      gaps.push({
        topic: question.split(/\s+/).slice(0, 3).join(' '),
        question: question.endsWith('?') ? question : `${question}?`,
        examples: [n],
        draftAnswer: block.match(/Agent: (.*)/)?.[1] || '',
      });
    }
    return `Here you go:\n\`\`\`json\n${JSON.stringify({ gaps: gaps.slice(0, 5) })}\n\`\`\``; // fenced on purpose
  }
  if (system.includes('quick-reply questions')) {
    const titles = [...user.matchAll(/^## (.*)$/gm)].map((m) => m[1]);
    return JSON.stringify({ questions: titles.slice(0, 4).map((t) => `Tell me about ${t.toLowerCase()}`) });
  }
  return null;
}

function streamAnswer(res, messages) {
  const system = messages.find((m) => m.role === 'system')?.content || '';
  const user = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const last = messages.at(-1);
  const toolResult = last?.role === 'tool' ? last.content : String(user).startsWith('[I pressed Confirm') ? user.split('\n')[1] : null;
  if (toolResult) {
    sse(res, delta({ content: `Mock result: ${toolResult}` }));
    sse(res, delta({}, 'stop'));
    return;
  }
  // Default (the support agent): answer with the first line of the retrieved knowledge.
  const reply = assistReply(system, String(user)) ?? `Mock answer: ${firstKnowledgeLine(system).slice(0, 90)}`;
  for (const word of reply.split(/(?<= )/)) sse(res, delta({ content: word }));
  sse(res, delta({}, 'stop'));
}

export function startMockLLM(port = 0, host = '127.0.0.1') {
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    let json = {};
    try {
      json = body ? JSON.parse(body) : {};
    } catch {
      res.writeHead(400).end();
      return;
    }

    if (req.method === 'GET' && req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'mock-chat' }, { id: 'mock-embed' }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/embeddings') {
      const input = Array.isArray(json.input) ? json.input : [json.input];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: input.map((text, index) => ({ index, embedding: embed(text) })) }));
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      const messages = json.messages || [];
      const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
      const confirmed = lastUser.startsWith('[I pressed Confirm');
      const canCallTool = json.tools?.length && messages.at(-1)?.role === 'user' && !confirmed;
      const waiting = /waiting_for_confirmation/.test(messages.at(-1)?.content || '');
      // "break the AI" simulates a provider that fails after the tool result has been sent to it.
      if (!canCallTool && !waiting && messages.some((m) => m.role === 'user' && /break the AI/.test(m.content))) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'mock failure' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const action = canCallTool && chooseAction(json.tools, lastUser);
      if (canCallTool && /human/i.test(lastUser)) streamToolCall(res, 'handoff_to_human', { reason: 'Visitor asked for a human' });
      else if (action) streamToolCall(res, action.name, action.args);
      else streamAnswer(res, messages);
      sse(res, '[DONE]');
      res.end();
      return;
    }
    res.writeHead(404).end();
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const { port: actualPort } = server.address();
      resolve({ url: `http://${host}:${actualPort}`, close: () => new Promise((done) => server.close(done)) });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { url } = await startMockLLM(Number(process.env.MOCK_LLM_PORT) || 5099);
  console.log(`Mock LLM ready — OpenAI-compatible base URL: ${url}/v1 (models: mock-chat, mock-embed)`);
}
