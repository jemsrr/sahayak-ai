// OpenAI Chat Completions adapter. Also powers "OpenAI-compatible" servers
// (Groq, OpenRouter, Together, DeepSeek, Mistral, Ollama, LM Studio, ...) via a custom base URL.
import { AIError, chunkArray, readSSE, request, requestJSON, safeJSONParse } from '../http.js';

const NON_CHAT_MODEL = /(embed|whisper|tts|dall-e|moderation|image|audio|realtime|transcribe|search|davinci|babbage|sora)/i;

export function toOpenAIMessages(system, messages) {
  const out = [];
  if (system) out.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant') {
      const msg = { role: 'assistant', content: m.content || null };
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: JSON.stringify(c.args || {}) },
        }));
      }
      out.push(msg);
    } else if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
  }
  return out;
}

export function createOpenAIProvider({ apiKey, baseUrl, official = true, provider = 'openai' }) {
  if (!baseUrl) throw new AIError('A base URL is required for this provider.', { provider, code: 'not_configured' });
  const base = baseUrl.replace(/\/+$/, '');
  const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};

  return {
    id: provider,

    async chat({ model, system, messages, tools = [], temperature, maxTokens, onText, signal }) {
      const body = { model, messages: toOpenAIMessages(system, messages), stream: true };
      if (official) body.stream_options = { include_usage: true };
      if (tools.length) {
        body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
      }
      if (temperature != null) body.temperature = temperature;
      // Newer official models only accept max_completion_tokens; most compatible servers use max_tokens.
      if (maxTokens) body[official ? 'max_completion_tokens' : 'max_tokens'] = maxTokens;

      const send = () => request(`${base}/chat/completions`, { headers, body, signal, provider });
      let res;
      try {
        res = await send();
      } catch (err) {
        // Reasoning models reject custom temperatures — retry once with the model default.
        if (err.code === 'bad_request' && body.temperature != null && /temperature/i.test(err.message)) {
          delete body.temperature;
          res = await send();
        } else throw err;
      }

      let text = '';
      const calls = [];
      let usage = { inputTokens: 0, outputTokens: 0 };
      let finishReason;

      await readSSE(res, ({ data }) => {
        if (data === '[DONE]') return;
        const json = JSON.parse(data);
        if (json.error) throw new AIError(`${provider} stream error: ${json.error.message || 'unknown'}`, { provider });
        if (json.usage) {
          usage = { inputTokens: json.usage.prompt_tokens || 0, outputTokens: json.usage.completion_tokens || 0 };
        }
        const choice = json.choices?.[0];
        if (!choice) return;
        const delta = choice.delta || {};
        if (delta.content) {
          text += delta.content;
          onText?.(delta.content);
        }
        for (const tc of delta.tool_calls || []) {
          const index = tc.index ?? calls.length;
          calls[index] ??= { id: '', name: '', args: '' };
          if (tc.id) calls[index].id = tc.id;
          if (tc.function?.name) calls[index].name = tc.function.name;
          if (tc.function?.arguments) calls[index].args += tc.function.arguments;
        }
        if (choice.finish_reason) finishReason = choice.finish_reason;
      });

      const toolCalls = calls
        .filter(Boolean)
        .map((c, i) => ({ id: c.id || `call_${i}`, name: c.name, args: safeJSONParse(c.args) }));

      return { text, toolCalls, usage, finishReason, raw: null };
    },

    async embed({ model, texts, dimensions }) {
      const vectors = [];
      let sendDimensions = Boolean(dimensions);
      for (const batch of chunkArray(texts, 96)) {
        const call = () =>
          requestJSON(`${base}/embeddings`, {
            headers,
            body: { model, input: batch, ...(sendDimensions ? { dimensions } : {}) },
            provider,
          });
        let json;
        try {
          json = await call();
        } catch (err) {
          // Older embedding models don't support `dimensions` — fall back to native size.
          if (!(sendDimensions && err.code === 'bad_request' && /dimension/i.test(err.message))) throw err;
          sendDimensions = false;
          json = await call();
        }
        const data = [...(json.data || [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        vectors.push(...data.map((d) => d.embedding));
      }
      return vectors;
    },

    async listModels() {
      const json = await requestJSON(`${base}/models`, { method: 'GET', headers, provider, timeoutMs: 20_000 });
      const list = Array.isArray(json) ? json : json.data || json.models || [];
      return list
        .map((m) => (typeof m === 'string' ? m : m.id || m.name))
        .filter(Boolean)
        .sort()
        .map((id) => ({ id, label: id, chat: !NON_CHAT_MODEL.test(id), embedding: /embed/i.test(id) }));
    },
  };
}
