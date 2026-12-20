// Anthropic Claude adapter (Messages API). Claude has no embeddings endpoint —
// pair it with Gemini, OpenAI or Voyage for the knowledge-base embeddings.
import { AIError, readSSE, request, requestJSON, safeJSONParse } from '../http.js';

const BASE_URL = 'https://api.anthropic.com/v1';
const PROVIDER = 'anthropic';
const DEFAULT_MAX_TOKENS = 1024; // Anthropic requires max_tokens on every request

/** Internal normalised messages -> Anthropic `messages` (strictly alternating roles). */
export function toAnthropicMessages(messages) {
  const out = [];
  const push = (role, blocks) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: [...blocks] });
  };

  for (const m of messages) {
    if (m.role === 'user') push('user', [{ type: 'text', text: m.content || ' ' }]);
    else if (m.role === 'assistant') {
      if (m.raw?.provider === PROVIDER) push('assistant', m.raw.content);
      else {
        const blocks = [];
        if (m.content) blocks.push({ type: 'text', text: m.content });
        for (const c of m.toolCalls || []) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args || {} });
        push('assistant', blocks);
      }
    } else if (m.role === 'tool') {
      push('user', [{ type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }]);
    }
  }
  // The conversation must start with a user turn.
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

export function createAnthropicProvider({ apiKey }) {
  const headers = { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };

  return {
    id: PROVIDER,

    async chat({ model, system, messages, tools = [], temperature, maxTokens, onText, signal }) {
      const body = {
        model,
        max_tokens: maxTokens || DEFAULT_MAX_TOKENS,
        messages: toAnthropicMessages(messages),
        stream: true,
      };
      if (system) body.system = system;
      if (temperature != null) body.temperature = temperature;
      if (tools.length) body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));

      const res = await request(`${BASE_URL}/messages`, { headers, body, signal, provider: PROVIDER });

      let text = '';
      const blocks = [];
      const usage = { inputTokens: 0, outputTokens: 0 };
      let finishReason;

      await readSSE(res, ({ data }) => {
        const json = JSON.parse(data);
        switch (json.type) {
          case 'message_start':
            usage.inputTokens = json.message?.usage?.input_tokens || 0;
            usage.outputTokens = json.message?.usage?.output_tokens || 0;
            break;
          case 'content_block_start':
            blocks[json.index] = { ...json.content_block, partialJson: '' };
            break;
          case 'content_block_delta': {
            const block = blocks[json.index];
            if (!block) break;
            if (json.delta?.type === 'text_delta') {
              block.text = (block.text || '') + json.delta.text;
              text += json.delta.text;
              onText?.(json.delta.text);
            } else if (json.delta?.type === 'input_json_delta') {
              block.partialJson += json.delta.partial_json;
            }
            break;
          }
          case 'message_delta':
            if (json.delta?.stop_reason) finishReason = json.delta.stop_reason;
            if (json.usage?.output_tokens != null) usage.outputTokens = json.usage.output_tokens;
            if (json.usage?.input_tokens) usage.inputTokens = json.usage.input_tokens;
            break;
          case 'error':
            throw new AIError(`Anthropic error: ${json.error?.message || 'stream failed'}`, {
              provider: PROVIDER,
              code: json.error?.type === 'overloaded_error' ? 'unavailable' : 'provider_error',
            });
          default:
            break;
        }
      });

      const content = [];
      const toolCalls = [];
      for (const block of blocks) {
        if (!block) continue;
        if (block.type === 'text' && block.text) content.push({ type: 'text', text: block.text });
        if (block.type === 'tool_use') {
          const input = block.partialJson ? safeJSONParse(block.partialJson) : block.input || {};
          content.push({ type: 'tool_use', id: block.id, name: block.name, input });
          toolCalls.push({ id: block.id, name: block.name, args: input });
        }
      }

      return { text, toolCalls, usage, finishReason, raw: { provider: PROVIDER, content } };
    },

    async embed() {
      throw new AIError('Anthropic does not offer an embeddings API. Choose Gemini, OpenAI or Voyage for embeddings.', {
        provider: PROVIDER,
        code: 'not_configured',
      });
    },

    async listModels() {
      const json = await requestJSON(`${BASE_URL}/models?limit=1000`, { method: 'GET', headers, provider: PROVIDER, timeoutMs: 20_000 });
      return (json.data || []).map((m) => ({ id: m.id, label: m.display_name || m.id, chat: true, embedding: false }));
    },
  };
}
