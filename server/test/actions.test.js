// AI actions: building the tool, the HTTP request and the result the AI sees. Uses a local test API, no database.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import './helpers.js';

process.env.ALLOW_PRIVATE_AI_URLS = 'true'; // the test API runs on 127.0.0.1

const { buildRequest, errorReason, humanize, pickFields, readInputs, resultText } = await import('../src/services/actions/request.js');
const { buildActionTools, runAction, runForModel } = await import('../src/services/actions/index.js');
const { buildSystemPrompt } = await import('../src/services/chat/agent.js');
const { encryptSecret } = await import('../src/utils/crypto.js');

const input = (name, extra = {}) => ({ name, type: 'text', description: '', required: true, ...extra });

describe('action tools', () => {
  it('describes each action to the model with a unique, valid name', () => {
    const action = { name: 'Check order status', description: 'Use for orders.', inputs: [input('order_number'), input('email', { type: 'email', required: false })] };
    const tools = buildActionTools([action, action, { ...action, name: 'ઓર્ડર' }, { ...action, name: 'Handoff to human' }], ['handoff_to_human']);
    assert.deepEqual(tools.map((t) => t.name), ['check_order_status', 'check_order_status_2', 'action', 'handoff_to_human_2']);
    assert.deepEqual(tools[0].tool.parameters.required, ['order_number']);
    assert.equal(tools[0].tool.parameters.properties.email.type, 'string');
    assert.equal(tools[0].tool.description, 'Use for orders.');
  });

  it('tells the model about the Confirm button', () => {
    const [{ tool }] = buildActionTools([{ name: 'Cancel', description: 'Cancels it.', inputs: [], requireConfirmation: true }]);
    assert.match(tool.description, /only runs after they press it/);
    assert.equal('required' in tool.parameters, false);
  });
});

describe('action inputs', () => {
  it('accepts valid values, converts types and drops anything unknown', () => {
    const inputs = [input('order'), input('email', { type: 'email' }), input('amount', { type: 'number' }), input('gift', { type: 'boolean' })];
    const { values, problems } = readInputs(inputs, { order: ' 1042 ', email: 'a@b.co', amount: '1,299.50', gift: 'yes', admin: true });
    assert.deepEqual(values, { order: '1042', email: 'a@b.co', amount: 1299.5, gift: true });
    assert.deepEqual(problems, []);
  });

  it('reports missing and invalid details instead of running', () => {
    const inputs = [input('orderNumber'), input('email', { type: 'email' }), input('count', { type: 'number' }), input('note', { required: false })];
    assert.deepEqual(readInputs(inputs, { email: 'nope', count: 'many', orderNumber: ' ' }).problems, [
      'Order number is missing.',
      'Email must be a valid email address.',
      'Count must be a number.',
    ]);
    assert.equal(readInputs([input('a')], { a: { $gt: '' } }).problems.length, 1);
    assert.equal(readInputs([input('constructor')], {}).problems.length, 1);
    assert.equal(readInputs([input('a')], null).problems.length, 1);
    assert.equal(humanize('order_number'), 'Order number');
  });
});

describe('action request', () => {
  it('puts details in the URL, then in the query or the JSON body', () => {
    const url = 'https://api.test/orders/{{order}}?lang=en';
    const values = { order: 'A 1/2?x=1', email: 'a+b@c.co' };
    const get = buildRequest({ method: 'GET', url }, values);
    assert.equal(get.url.href, 'https://api.test/orders/A%201%2F2%3Fx%3D1?lang=en&email=a%2Bb%40c.co');
    assert.equal(get.body, undefined);
    const post = buildRequest({ method: 'POST', url }, values);
    assert.equal(post.url.search, '?lang=en');
    assert.deepEqual(JSON.parse(post.body), { email: 'a+b@c.co' });
  });

  it('never lets a value change the path or the website', () => {
    const at = (order) => buildRequest({ method: 'GET', url: 'https://api.test/orders/{{order}}/info' }, { order });
    for (const bad of ['..', '.']) assert.throws(() => at(bad), /invalid path/);
    for (const odd of ['../admin', '//evil.test', '@evil.test', '%2e%2e', '1#x', '\\..\\admin']) {
      const { url } = at(odd);
      assert.equal(url.host, 'api.test');
      assert.match(url.pathname, /^\/orders\/[^/]+\/info$/);
    }
  });
});

describe('action result', () => {
  const data = { order: { status: 'shipped', cost: 12, items: [{ name: 'Mug', supplier: 'X' }, { name: 'Pen' }] }, customer: { phone: '1' } };

  it('keeps only the fields the owner allowed', () => {
    assert.deepEqual(pickFields(data, ['order.status', 'order.items.name']), { order: { status: 'shipped', items: [{ name: 'Mug' }, { name: 'Pen' }] } });
    assert.deepEqual(pickFields(data, ['order', 'order.status']), { order: data.order });
    assert.deepEqual(pickFields([data, data], ['order.cost']), [{ order: { cost: 12 } }, { order: { cost: 12 } }]);
    assert.deepEqual(pickFields(data, ['missing.field', '__proto__.x']), {});
    assert.equal(pickFields(data, []), data);
    assert.equal(resultText('<html>secret</html>', ['status']), '{}'); // not JSON, so nothing was allowed
    assert.ok(resultText({ text: 'x'.repeat(50_000) }, []).length < 6100);
  });

  it('finds a readable reason in common error formats', () => {
    assert.equal(errorReason({ error: 'Order not found' }), 'Order not found');
    assert.equal(errorReason({ error: { message: 'Already shipped' } }), 'Already shipped');
    assert.equal(errorReason({ detail: [{ loc: 1 }] }), '');
    assert.equal(errorReason('<html>'), '');
  });
});

describe('running an action', () => {
  let server;
  let base;
  const seen = [];
  before(async () => {
    server = http.createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const reply = (status, data, headers = {}) => res.writeHead(status, headers).end(typeof data === 'string' ? data : JSON.stringify(data));
      if (req.url === '/redirect') return reply(302, '', { location: `${base}/stolen` });
      if (req.url === '/broken') return reply(500, { error: 'stack trace' });
      if (req.url === '/hangup') return req.socket.destroy();
      if (req.url === '/shipped') return reply(409, { error: 'Already shipped.' });
      if (req.url === '/denied') return reply(401, { error: 'Bad key sk_123' });
      if (req.url === '/empty') return res.writeHead(204).end();
      if (req.url === '/huge') return reply(200, 'x'.repeat(600 * 1024));
      return reply(200, { status: 'shipped', internalNote: 'VIP' });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  const run = (path, extra = {}, values = {}) => runAction({ method: 'GET', url: `${base}${path}`, headers: [], responseFields: [], ...extra }, values);

  it('sends the decrypted header and returns only allowed fields', async () => {
    const outcome = await run('/orders/{{id}}', { headers: [{ name: 'Authorization', value: encryptSecret('Bearer s3cret') }], responseFields: ['status'] }, { id: '7', email: 'a@b.co' });
    const request = seen.at(-1);
    assert.equal(request.url, '/orders/7?email=a%40b.co');
    assert.equal(request.headers.authorization, 'Bearer s3cret');
    assert.deepEqual([outcome.state, outcome.httpStatus, outcome.result], ['ok', 200, '{"status":"shipped"}']);
    assert.deepEqual(runForModel(outcome), { status: 'success', result: '{"status":"shipped"}' });
  });

  it('sends a JSON body for changes and accepts an empty answer', async () => {
    const outcome = await run('/empty', { method: 'POST' }, { email: 'a@b.co' });
    assert.equal(seen.at(-1).body, '{"email":"a@b.co"}');
    assert.equal(seen.at(-1).headers['content-type'], 'application/json');
    assert.deepEqual([outcome.state, outcome.result], ['ok', 'Done.']);
  });

  it('passes on why the API said no, but not authentication details', async () => {
    assert.deepEqual(await run('/shipped', { method: 'POST' }).then((o) => [o.state, o.result]), ['failed', 'Already shipped.']);
    assert.deepEqual(await run('/denied').then((o) => [o.state, o.result]), ['failed', 'The request was refused.']);
  });

  it('does not follow redirects, so a secret header stays with one host', async () => {
    const before = seen.length;
    const outcome = await run('/redirect');
    assert.equal(outcome.state, 'failed');
    assert.equal(seen.length, before + 1);
  });

  it('never claims success or failure when a change got no clear answer, and sends it once', async () => {
    for (const path of ['/broken', '/hangup', '/huge']) {
      const before = seen.length;
      const outcome = await run(path, { method: 'POST' });
      assert.equal(outcome.state, 'unknown', path);
      assert.equal(seen.length, before + 1, `${path} was sent once`);
      assert.doesNotMatch(JSON.stringify(runForModel(outcome)), /stack trace/);
    }
    assert.equal((await run('/broken')).state, 'failed'); // a failed lookup changed nothing
  });

  it('reports an address that cannot be reached as not done', async () => {
    const outcome = await runAction({ method: 'POST', url: 'http://127.0.0.1:1/', headers: [], responseFields: [] }, {});
    assert.deepEqual([outcome.state, outcome.error], ['failed', 'The API refused the connection.']);
  });
});

describe('agent prompt with actions', () => {
  const bot = { name: 'Helper', tone: 'friendly', handoffEnabled: true };

  it('adds tool rules only when the bot has actions', () => {
    assert.doesNotMatch(buildSystemPrompt({ bot, orgName: 'Acme', contexts: [] }), /tool result/i);
    const prompt = buildSystemPrompt({ bot, orgName: 'Acme', contexts: [], hasActions: true });
    assert.match(prompt, /<knowledge_base>, tool results and this conversation/);
    assert.match(prompt, /Never guess, invent/);
  });

  it('says that a waiting action is not done yet', () => {
    const pending = { name: 'Cancel order', details: [{ label: 'Order number', value: '1043' }] };
    const prompt = buildSystemPrompt({ bot, orgName: 'Acme', contexts: [], hasActions: true, pending });
    assert.match(prompt, /"Cancel order" \(Order number: 1043\) is NOT done yet/);
  });
});
