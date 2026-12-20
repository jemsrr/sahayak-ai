// Catalog of supported AI providers. The dashboard renders its settings UI from
// this list, so adding a provider = one adapter file + one entry here.
import { AIError } from './http.js';
import { createAnthropicProvider } from './providers/anthropic.js';
import { createGeminiProvider } from './providers/gemini.js';
import { createOpenAIProvider } from './providers/openai.js';
import { createVoyageProvider } from './providers/voyage.js';

export const PROVIDERS = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    description: 'Free tier available — the easiest way to get started. Powers both chat and embeddings.',
    chat: true,
    embedding: true,
    needsKey: true,
    needsBaseUrl: false,
    keyUrl: 'https://aistudio.google.com/apikey',
    defaults: { chatModel: 'gemini-flash-latest', embeddingModel: 'gemini-embedding-001', dimensions: 768 },
    backupChatModel: 'gemini-flash-lite-latest', // answers when the chosen model is overloaded (see backup.js)
    suggestedChatModels: ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    suggestedEmbeddingModels: ['gemini-embedding-001', 'gemini-embedding-2'],
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    description: 'GPT models and text-embedding-3 embeddings.',
    chat: true,
    embedding: true,
    needsKey: true,
    needsBaseUrl: false,
    keyUrl: 'https://platform.openai.com/api-keys',
    defaults: { chatModel: 'gpt-5-mini', embeddingModel: 'text-embedding-3-small', dimensions: 768 },
    suggestedChatModels: ['gpt-5-mini', 'gpt-5', 'gpt-5-nano'],
    suggestedEmbeddingModels: ['text-embedding-3-small', 'text-embedding-3-large'],
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    description: 'Claude models for chat. Pair with Gemini, OpenAI or Voyage for embeddings.',
    chat: true,
    embedding: false,
    needsKey: true,
    needsBaseUrl: false,
    keyUrl: 'https://console.anthropic.com/settings/keys',
    defaults: { chatModel: 'claude-opus-5-5' },
    suggestedChatModels: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    suggestedEmbeddingModels: [],
  },
  openai_compatible: {
    id: 'openai_compatible',
    label: 'OpenAI-compatible',
    description: 'Groq, OpenRouter, Together, DeepSeek, Mistral, Ollama, LM Studio — any server that speaks the OpenAI API.',
    chat: true,
    embedding: true,
    needsKey: false,
    needsBaseUrl: true,
    baseUrlPlaceholder: 'https://api.groq.com/openai/v1',
    keyUrl: null,
    defaults: { chatModel: '', embeddingModel: '', dimensions: null },
    suggestedChatModels: [],
    suggestedEmbeddingModels: [],
  },
  voyage: {
    id: 'voyage',
    label: 'Voyage AI',
    description: 'High-quality embeddings only (a good partner for Claude).',
    chat: false,
    embedding: true,
    needsKey: true,
    needsBaseUrl: false,
    keyUrl: 'https://dashboard.voyageai.com/',
    defaults: { embeddingModel: 'voyage-3.5', dimensions: 1024 },
    suggestedChatModels: [],
    suggestedEmbeddingModels: ['voyage-3.5', 'voyage-3.5-lite', 'voyage-3-large'],
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS);

export function createClient(providerId, { apiKey, baseUrl }) {
  switch (providerId) {
    case 'gemini':
      return createGeminiProvider({ apiKey });
    case 'openai':
      return createOpenAIProvider({ apiKey, baseUrl: 'https://api.openai.com/v1', official: true, provider: 'openai' });
    case 'openai_compatible':
      return createOpenAIProvider({ apiKey, baseUrl, official: false, provider: 'openai_compatible' });
    case 'anthropic':
      return createAnthropicProvider({ apiKey });
    case 'voyage':
      return createVoyageProvider({ apiKey });
    default:
      throw new AIError(`Unknown AI provider "${providerId}".`, { code: 'not_configured' });
  }
}
