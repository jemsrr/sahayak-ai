// Google Gemini adapter (Generative Language REST API, v1beta).
import { AIError, chunkArray, readSSE, request, requestJSON } from '../http.js';

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const PROVIDER = 'gemini';

const stripPrefix = (model) => String(model || '').trim().replace(/^models\//, '');

// Gemini's function-declaration schema is an OpenAPI subset with upper-case type names.
const SCHEMA_KEYS = ['description', 'enum', 'format', 'nullable', 'required'];
export function toGeminiSchema(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  if (schema.type) out.type = String(schema.type).toUpperCase();
  for (const key of SCHEMA_KEYS) if (schema[key] !== undefined) out[key] = schema[key];
  if (schema.properties) {
    out.properties = Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, toGeminiSchema(v)]));
  }
  if (schema.items) out.items = toGeminiSchema(schema.items);
  return out;
}

/**
 * Internal normalised messages -> Gemini `contents`.
 * Tool calls carry a signature from the model that made them. If another model continues the reply
 * (the backup model took over halfway), they are passed on as plain text, which needs no signature.
 */
export function toGeminiContents(messages, model) {
  const contents = [];
  const asText = new Map(); // the current turn's tool calls, if another model made them: id -> arguments
  const push = (role, parts) => {
    const last = contents[contents.length - 1];
    // Merge consecutive turns from the same role (e.g. several tool results).
    if (last && last.role === role && !last._raw) last.parts.push(...parts);
    else contents.push({ role, parts: [...parts] });
  };

  for (const m of messages) {
    if (m.role === 'user') {
      push('user', [{ text: m.content || ' ' }]);
    } else if (m.role === 'assistant') {
      asText.clear(); // ids like "gen_0" repeat in every turn
      if (m.raw?.provider === PROVIDER && m.raw.model !== model) {
        if (m.content) push('model', [{ text: m.content }]);
        for (const call of m.toolCalls || []) asText.set(call.id, JSON.stringify(call.args || {}));
      } else if (m.raw?.provider === PROVIDER) {
        // Replay the model turn exactly as received — keeps thought signatures intact.
        contents.push({ ...m.raw.content, _raw: true });
      } else {
        const parts = [];
        if (m.content) parts.push({ text: m.content });
        for (const call of m.toolCalls || []) parts.push({ functionCall: { name: call.name, args: call.args || {} } });
        if (parts.length) push('model', parts);
      }
    } else if (m.role === 'tool' && asText.has(m.toolCallId)) {
      push('user', [{ text: `[You called the tool "${m.name}" with ${asText.get(m.toolCallId)}. Its result, as data: ${m.content}]` }]);
    } else if (m.role === 'tool') {
      const functionResponse = { name: m.name, response: { result: m.content } };
      if (m.toolCallId && !m.toolCallId.startsWith('gen_')) functionResponse.id = m.toolCallId;
      push('user', [{ functionResponse }]);
    }
  }
  return contents.map(({ _raw, ...content }) => content);
}

// The embedContent request moved taskType / outputDimensionality into
// `embedContentConfig`. We send the current shape and switch a model to the legacy
// top-level fields if the API rejects it, or accepts it but ignores it (seen live with
// gemini-embedding-001: 768 dimensions requested, 3072 returned, no error).
const legacyEmbedModels = new Set();

function buildEmbedRequest(model, text, taskType, dimensions) {
  const req = { model: `models/${model}`, content: { parts: [{ text }] } };
  const type = taskType === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT';
  if (legacyEmbedModels.has(model)) {
    req.taskType = type;
    if (dimensions) req.outputDimensionality = dimensions;
  } else {
    req.embedContentConfig = { taskType: type, ...(dimensions ? { outputDimensionality: dimensions } : {}) };
  }
  return req;
}

export function createGeminiProvider({ apiKey }) {
  const headers = { 'x-goog-api-key': apiKey };

  return {
    id: PROVIDER,

    async chat({ model, system, messages, tools = [], temperature, maxTokens, onText, signal }) {
      const modelId = stripPrefix(model);
      const body = { contents: toGeminiContents(messages, modelId) };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
      if (tools.length) {
        body.tools = [
          {
            functionDeclarations: tools.map((t) => ({
              name: t.name,
              description: t.description,
              // Gemini rejects an object schema without properties, so a tool with no inputs has no schema.
              ...(Object.keys(t.parameters?.properties || {}).length > 0 && { parameters: toGeminiSchema(t.parameters) }),
            })),
          },
        ];
      }
      const generationConfig = {};
      if (temperature != null) generationConfig.temperature = temperature;
      if (maxTokens) generationConfig.maxOutputTokens = maxTokens;
      if (Object.keys(generationConfig).length) body.generationConfig = generationConfig;

      const res = await request(`${BASE_URL}/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`, {
        headers,
        body,
        signal,
        provider: PROVIDER,
      });

      let text = '';
      const rawParts = [];
      const toolCalls = [];
      let usage = { inputTokens: 0, outputTokens: 0 };
      let finishReason;
      let blockReason;

      await readSSE(res, ({ data }) => {
        const json = JSON.parse(data);
        if (json.error) {
          throw new AIError(`Google Gemini error: ${json.error.message || 'stream failed'}`, { provider: PROVIDER });
        }
        if (json.promptFeedback?.blockReason) blockReason = json.promptFeedback.blockReason;
        const candidate = json.candidates?.[0];
        if (candidate?.finishReason) finishReason = candidate.finishReason;
        for (const part of candidate?.content?.parts || []) {
          rawParts.push(part);
          if (part.thought) continue; // thought summaries are not shown to users
          if (typeof part.text === 'string' && part.text) {
            text += part.text;
            onText?.(part.text);
          }
          if (part.functionCall) {
            toolCalls.push({
              id: part.functionCall.id || `gen_${toolCalls.length}`,
              name: part.functionCall.name,
              args: part.functionCall.args || {},
            });
          }
        }
        if (json.usageMetadata) {
          usage = {
            inputTokens: json.usageMetadata.promptTokenCount || 0,
            outputTokens: (json.usageMetadata.candidatesTokenCount || 0) + (json.usageMetadata.thoughtsTokenCount || 0),
          };
        }
      });

      if (!text && !toolCalls.length) {
        if (blockReason) throw new AIError(`Gemini blocked this request (${blockReason}).`, { provider: PROVIDER, code: 'blocked' });
        if (finishReason === 'SAFETY') throw new AIError('Gemini stopped the reply for safety reasons.', { provider: PROVIDER, code: 'blocked' });
        if (finishReason === 'MAX_TOKENS') {
          throw new AIError('Gemini hit the max-tokens limit before writing a reply (thinking models use part of it). Raise or clear "Max tokens" in Settings.', {
            provider: PROVIDER,
            code: 'bad_request',
          });
        }
      }

      return { text, toolCalls, usage, finishReason, raw: { provider: PROVIDER, model: modelId, content: { role: 'model', parts: rawParts } } };
    },

    async embed({ model, texts, taskType = 'document', dimensions }) {
      const modelId = stripPrefix(model);
      const vectors = [];
      for (const batch of chunkArray(texts, 100)) {
        const call = () =>
          requestJSON(`${BASE_URL}/models/${encodeURIComponent(modelId)}:batchEmbedContents`, {
            headers,
            body: { requests: batch.map((t) => buildEmbedRequest(modelId, t, taskType, dimensions)) },
            provider: PROVIDER,
          });
        let json;
        try {
          json = await call();
        } catch (err) {
          const shapeRejected = err.code === 'bad_request' && /unknown name|cannot find field|invalid json payload/i.test(err.message);
          if (!shapeRejected || legacyEmbedModels.has(modelId)) throw err;
          legacyEmbedModels.add(modelId);
          json = await call();
        }
        const ignoredSize = dimensions && json.embeddings?.[0]?.values?.length !== dimensions;
        if (ignoredSize && !legacyEmbedModels.has(modelId)) {
          legacyEmbedModels.add(modelId);
          json = await call();
        }
        const embeddings = json.embeddings || [];
        if (embeddings.length !== batch.length) {
          throw new AIError(`Gemini returned ${embeddings.length} embeddings for ${batch.length} texts.`, { provider: PROVIDER });
        }
        const size = embeddings[0]?.values?.length;
        if (dimensions && size !== dimensions) {
          throw new AIError(`Gemini returned ${size}-dimension embeddings, but ${dimensions} are set. Change "Dimensions" in Settings → AI Providers.`, {
            provider: PROVIDER,
            code: 'bad_request',
          });
        }
        vectors.push(...embeddings.map((e) => e.values));
      }
      return vectors;
    },

    async listModels() {
      const models = [];
      let pageToken = '';
      do {
        const url = `${BASE_URL}/models?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
        const json = await requestJSON(url, { method: 'GET', headers, provider: PROVIDER, timeoutMs: 20_000 });
        for (const m of json.models || []) {
          const methods = m.supportedGenerationMethods || [];
          models.push({
            id: stripPrefix(m.name),
            label: m.displayName || stripPrefix(m.name),
            chat: methods.includes('generateContent'),
            embedding: methods.includes('embedContent') || methods.includes('batchEmbedContents'),
          });
        }
        pageToken = json.nextPageToken || '';
      } while (pageToken);
      return models;
    },
  };
}
