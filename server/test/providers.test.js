import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { jsonResponse, mockFetch, sseResponse } from './helpers.js';

const { createGeminiProvider, toGeminiContents, toGeminiSchema } = await import('../src/services/ai/providers/gemini.js');
const { createAnthropicProvider, toAnthropicMessages } = await import('../src/services/ai/providers/anthropic.js');
const { createOpenAIProvider } = await import('../src/services/ai/providers/openai.js');
const { AIError } = await import('../src/services/ai/http.js');

const TOOL = {
  name: 'handoff_to_human',
  description: 'Transfer to a human',
  parameters: { type: 'object', properties: { reason: { type: 'string' } }, required: ['reason'] },
};

describe('Gemini adapter', () => {
  it('streams text, collects usage and sends the right request', async () => {
    const calls = mockFetch(() =>
      sseResponse([
        { data: { candidates: [{ content: { role: 'model', parts: [{ text: 'નમસ્તે! ' }] } }] } },
        { data: { candidates: [{ content: { role: 'model', parts: [{ text: 'How can I help?' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 42, candidatesTokenCount: 7, thoughtsTokenCount: 3 } } },
      ]),
    );
    const deltas = [];
    const gemini = createGeminiProvider({ apiKey: 'test-key' });
    const result = await gemini.chat({
      model: 'models/gemini-flash-latest',
      system: 'Be nice',
      messages: [{ role: 'user', content: 'Hi' }],
      tools: [TOOL, { name: 'store_hours', description: 'Opening hours', parameters: { type: 'object', properties: {} } }],
      temperature: 0.4,
      onText: (t) => deltas.push(t),
    });

    assert.equal(result.text, 'નમસ્તે! How can I help?');
    assert.deepEqual(deltas, ['નમસ્તે! ', 'How can I help?']);
    assert.deepEqual(result.usage, { inputTokens: 42, outputTokens: 10 });
    assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:streamGenerateContent?alt=sse');
    assert.equal(calls[0].init.headers['x-goog-api-key'], 'test-key');
    assert.deepEqual(calls[0].body.systemInstruction, { parts: [{ text: 'Be nice' }] });
    assert.equal(calls[0].body.tools[0].functionDeclarations[0].parameters.type, 'OBJECT');
    assert.deepEqual(calls[0].body.tools[0].functionDeclarations[1], { name: 'store_hours', description: 'Opening hours' });
    assert.equal(calls[0].body.generationConfig.temperature, 0.4);
    assert.equal(calls[0].body.generationConfig.maxOutputTokens, undefined, 'max tokens omitted when not set');
  });

  it('returns function calls and keeps raw parts (thought signatures) for replay', async () => {
    mockFetch(() =>
      sseResponse([
        { data: { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'handoff_to_human', args: { reason: 'angry' } }, thoughtSignature: 'sig-123' }] } }] } },
      ]),
    );
    const result = await createGeminiProvider({ apiKey: 'k' }).chat({ model: 'gemini-x', messages: [{ role: 'user', content: 'human please' }], tools: [TOOL] });
    assert.equal(result.toolCalls.length, 1);
    assert.equal(result.toolCalls[0].name, 'handoff_to_human');
    assert.deepEqual(result.toolCalls[0].args, { reason: 'angry' });
    assert.match(result.toolCalls[0].id, /^gen_/);
    assert.equal(result.raw.content.parts[0].thoughtSignature, 'sig-123');

    // Replay: raw model turn is sent back untouched, tool results become functionResponse parts.
    const contents = toGeminiContents([
      { role: 'user', content: 'human please' },
      { role: 'assistant', content: '', toolCalls: result.toolCalls, raw: result.raw },
      { role: 'tool', toolCallId: result.toolCalls[0].id, name: 'handoff_to_human', content: '{"status":"ok"}' },
    ], 'gemini-x');
    assert.equal(contents.length, 3);
    assert.equal(contents[1].parts[0].thoughtSignature, 'sig-123');
    assert.deepEqual(contents[2], { role: 'user', parts: [{ functionResponse: { name: 'handoff_to_human', response: { result: '{"status":"ok"}' } } }] });
  });

  it('passes tool calls on as text when another model continues the reply', () => {
    const turn = (model, order) => [
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'gen_0', name: 'check_order', args: { order } }],
        raw: { provider: 'gemini', model, content: { role: 'model', parts: [{ functionCall: { name: 'check_order', args: { order } }, thoughtSignature: `sig-${model}` }] } },
      },
      { role: 'tool', toolCallId: 'gen_0', name: 'check_order', content: `{"order":"${order}"}` },
    ];
    const contents = toGeminiContents([{ role: 'user', content: 'where?' }, ...turn('main', '1'), ...turn('backup', '2')], 'backup');
    assert.equal(contents.length, 3);
    assert.match(contents[0].parts[1].text, /"check_order" with \{"order":"1"\}.*\{"order":"1"\}/);
    assert.equal(contents[1].parts[0].thoughtSignature, 'sig-backup');
    assert.deepEqual(contents[2].parts, [{ functionResponse: { name: 'check_order', response: { result: '{"order":"2"}' } } }]);
    assert.doesNotMatch(JSON.stringify(contents), /sig-main/);
  });

  it('merges consecutive same-role turns', () => {
    const contents = toGeminiContents([
      { role: 'user', content: 'a' },
      { role: 'user', content: 'b' },
      { role: 'assistant', content: 'c' },
    ]);
    assert.deepEqual(contents, [
      { role: 'user', parts: [{ text: 'a' }, { text: 'b' }] },
      { role: 'model', parts: [{ text: 'c' }] },
    ]);
  });

  it('converts JSON schema to Gemini schema', () => {
    assert.deepEqual(toGeminiSchema({ type: 'object', additionalProperties: false, properties: { tags: { type: 'array', items: { type: 'string' } } } }), {
      type: 'OBJECT',
      properties: { tags: { type: 'ARRAY', items: { type: 'STRING' } } },
    });
  });

  it('maps HTTP 429 to a rate_limited AIError with the retry hint', async () => {
    mockFetch(() =>
      jsonResponse(
        { error: { code: 429, message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '31s' }] } },
        429,
      ),
    );
    await assert.rejects(
      createGeminiProvider({ apiKey: 'k' }).chat({ model: 'm', messages: [{ role: 'user', content: 'x' }] }),
      (err) => err instanceof AIError && err.code === 'rate_limited' && err.retryAfterMs === 31_000 && /Quota exceeded/.test(err.message),
    );
  });

  it('explains an empty MAX_TOKENS reply (thinking models)', async () => {
    mockFetch(() => sseResponse([{ data: { candidates: [{ content: { parts: [] }, finishReason: 'MAX_TOKENS' }] } }]));
    await assert.rejects(createGeminiProvider({ apiKey: 'k' }).chat({ model: 'm', messages: [{ role: 'user', content: 'x' }], maxTokens: 50 }), /max-tokens/);
  });

  it('embeds in batches, falling back to the legacy request shape if needed', async () => {
    const calls = mockFetch((call, n) => {
      if (n === 1) return jsonResponse({ error: { code: 400, message: 'Invalid JSON payload received. Unknown name "embedContentConfig"' } }, 400);
      return jsonResponse({ embeddings: call.body.requests.map((_, i) => ({ values: [i, 1, 2] })) });
    });
    const vectors = await createGeminiProvider({ apiKey: 'k' }).embed({ model: 'embed-rejects', texts: ['a', 'b'], taskType: 'query', dimensions: 3 });
    assert.deepEqual(vectors, [[0, 1, 2], [1, 1, 2]]);
    assert.deepEqual(calls[0].body.requests[0].embedContentConfig, { taskType: 'RETRIEVAL_QUERY', outputDimensionality: 3 });
    assert.equal(calls[1].body.requests[0].taskType, 'RETRIEVAL_QUERY');
    assert.equal(calls[1].body.requests[0].outputDimensionality, 3);
  });

  it('switches to the legacy shape when the API accepts but ignores the embedding config', async () => {
    const calls = mockFetch((call) =>
      jsonResponse({ embeddings: call.body.requests.map((r) => ({ values: r.outputDimensionality === 2 ? [1, 2] : [1, 2, 3, 4] })) }),
    );
    const gemini = createGeminiProvider({ apiKey: 'k' });
    assert.deepEqual(await gemini.embed({ model: 'embed-ignores', texts: ['a'], dimensions: 2 }), [[1, 2]]);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].body.requests[0].taskType, 'RETRIEVAL_DOCUMENT');
    // Remembered for this model, so later calls need one request.
    await gemini.embed({ model: 'embed-ignores', texts: ['b'], dimensions: 2 });
    assert.equal(calls.length, 3);
  });

  it('reports a vector size the model cannot produce instead of storing it', async () => {
    mockFetch((call) => jsonResponse({ embeddings: call.body.requests.map(() => ({ values: [1, 2, 3, 4] })) }));
    await assert.rejects(createGeminiProvider({ apiKey: 'k' }).embed({ model: 'embed-fixed', texts: ['a'], dimensions: 2 }), /4-dimension embeddings, but 2 are set/);
  });

  it('lists models with capabilities', async () => {
    mockFetch(() =>
      jsonResponse({
        models: [
          { name: 'models/gemini-flash-latest', displayName: 'Gemini Flash Latest', supportedGenerationMethods: ['generateContent', 'countTokens'] },
          { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
        ],
      }),
    );
    const models = await createGeminiProvider({ apiKey: 'k' }).listModels();
    assert.deepEqual(models, [
      { id: 'gemini-flash-latest', label: 'Gemini Flash Latest', chat: true, embedding: false },
      { id: 'gemini-embedding-001', label: 'gemini-embedding-001', chat: false, embedding: true },
    ]);
  });
});

describe('Anthropic adapter', () => {
  it('parses streamed text + tool_use blocks and usage', async () => {
    const calls = mockFetch(() =>
      sseResponse([
        { event: 'message_start', data: { type: 'message_start', message: { usage: { input_tokens: 120, output_tokens: 1 } } } },
        { event: 'content_block_start', data: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } },
        { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Let me get ' } } },
        { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'a human.' } } },
        { event: 'content_block_stop', data: { type: 'content_block_stop', index: 0 } },
        { event: 'content_block_start', data: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'handoff_to_human', input: {} } } },
        { event: 'content_block_delta', data: { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"reason": "refu' } } },
        { event: 'content_block_delta', data: { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: 'nd request"}' } } },
        { event: 'message_delta', data: { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 33 } } },
        { event: 'message_stop', data: { type: 'message_stop' } },
      ]),
    );
    const result = await createAnthropicProvider({ apiKey: 'sk-ant' }).chat({
      model: 'claude-sonnet-5-5',
      system: 'sys',
      messages: [{ role: 'user', content: 'refund pls' }],
      tools: [TOOL],
    });
    assert.equal(result.text, 'Let me get a human.');
    assert.deepEqual(result.toolCalls, [{ id: 'toolu_1', name: 'handoff_to_human', args: { reason: 'refund request' } }]);
    assert.deepEqual(result.usage, { inputTokens: 120, outputTokens: 33 });
    assert.equal(result.finishReason, 'tool_use');
    assert.equal(calls[0].init.headers['x-api-key'], 'sk-ant');
    assert.equal(calls[0].init.headers['anthropic-version'], '2023-06-01');
    assert.equal(calls[0].body.max_tokens, 1024, 'defaults max_tokens');
    assert.deepEqual(calls[0].body.tools[0].input_schema, TOOL.parameters);
    assert.equal(result.raw.content[1].input.reason, 'refund request');
  });

  it('builds alternating messages and groups tool results', () => {
    const messages = toAnthropicMessages([
      { role: 'assistant', content: 'Welcome!' },
      { role: 'user', content: 'hi' },
      { role: 'user', content: 'again' },
      { role: 'assistant', content: '', toolCalls: [{ id: 't1', name: 'a', args: {} }, { id: 't2', name: 'b', args: {} }] },
      { role: 'tool', toolCallId: 't1', name: 'a', content: '1' },
      { role: 'tool', toolCallId: 't2', name: 'b', content: '2' },
    ]);
    assert.equal(messages[0].role, 'user', 'leading assistant turn dropped');
    assert.equal(messages[0].content.length, 2, 'consecutive user turns merged');
    assert.deepEqual(messages[2].content.map((b) => b.tool_use_id), ['t1', 't2']);
  });
});

describe('OpenAI adapter', () => {
  it('assembles streamed tool-call fragments', async () => {
    mockFetch(() =>
      sseResponse([
        { data: { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_9', function: { name: 'handoff_to_human', arguments: '{"rea' } }] } }] } },
        { data: { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: 'son":"x"}' } }] } }] } },
        { data: { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] } },
        { data: { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } } },
        'data: [DONE]\n\n',
      ]),
    );
    const result = await createOpenAIProvider({ apiKey: 'k', baseUrl: 'https://api.openai.com/v1' }).chat({ model: 'gpt-x', messages: [{ role: 'user', content: 'hi' }], tools: [TOOL] });
    assert.deepEqual(result.toolCalls, [{ id: 'call_9', name: 'handoff_to_human', args: { reason: 'x' } }]);
    assert.deepEqual(result.usage, { inputTokens: 10, outputTokens: 5 });
  });

  it('retries without temperature when a model rejects it', async () => {
    const calls = mockFetch((call, n) =>
      n === 1
        ? jsonResponse({ error: { message: "Unsupported value: 'temperature' does not support 0.3 with this model." } }, 400)
        : sseResponse([{ data: { choices: [{ index: 0, delta: { content: 'ok' } }] } }, 'data: [DONE]\n\n']),
    );
    const result = await createOpenAIProvider({ apiKey: 'k', baseUrl: 'https://api.openai.com/v1' }).chat({ model: 'reasoner', messages: [{ role: 'user', content: 'hi' }], temperature: 0.3 });
    assert.equal(result.text, 'ok');
    assert.equal(calls[0].body.temperature, 0.3);
    assert.equal(calls[1].body.temperature, undefined);
  });
});
