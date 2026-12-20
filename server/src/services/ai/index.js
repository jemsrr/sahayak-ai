// Resolves a workspace's saved AI settings into ready-to-use chat / embedding runtimes.
import { env } from '../../config/env.js';
import { decryptSecret } from '../../utils/crypto.js';
import { chatWithBackup } from './backup.js';
import { AIError } from './http.js';
import { createClient, PROVIDERS } from './registry.js';

export { AIError, providerLabel } from './http.js';
export { PROVIDERS, PROVIDER_IDS } from './registry.js';

// Works with both Mongoose documents and lean() objects.
const plain = (org) => (typeof org.toObject === 'function' ? org.toObject({ flattenMaps: true }) : org);

/** Where a provider's credentials come from: the workspace (encrypted in Mongo) or the server .env fallback. */
export function getProviderCredentials(org, providerId) {
  const providers = plain(org).providers;
  const stored = providers instanceof Map ? providers.get(providerId) : providers?.[providerId];
  let apiKey = '';
  let keyError = null;
  if (stored?.apiKey) {
    try {
      apiKey = decryptSecret(stored.apiKey);
    } catch {
      keyError = 'The saved key could not be decrypted (ENCRYPTION_KEY changed?). Please enter it again.';
    }
  }
  let source = apiKey ? 'workspace' : null;
  if (!apiKey && env.fallbackKeys[providerId]) {
    apiKey = env.fallbackKeys[providerId];
    source = 'server';
  }
  return { apiKey, baseUrl: stored?.baseUrl || '', source, keyError };
}

/** Builds a provider client. `overrides` lets the settings page test a key before saving it. */
export function buildClient(org, providerId, overrides = {}) {
  const meta = PROVIDERS[providerId];
  if (!meta) throw new AIError(`Unknown AI provider "${providerId}".`, { code: 'not_configured' });
  const creds = { ...getProviderCredentials(org, providerId), ...overrides };
  if (meta.needsKey && !creds.apiKey) {
    throw new AIError(creds.keyError || `No API key set for ${meta.label}. Add one in Settings → AI Providers.`, {
      provider: providerId,
      code: 'not_configured',
    });
  }
  if (meta.needsBaseUrl && !creds.baseUrl) {
    throw new AIError(`Set a base URL for ${meta.label} in Settings → AI Providers.`, { provider: providerId, code: 'not_configured' });
  }
  return createClient(providerId, creds);
}

/** Identifies the vector space chunks were embedded in. Different signature => re-index needed. */
export const embeddingSignature = (cfg) => `${cfg.provider}/${cfg.model}/${cfg.dimensions || 'native'}`;

/**
 * Chat with the workspace's model. If it is overloaded, the provider's backup model answers instead;
 * `result.model` says which one did. Passing `override` (the settings page's Test button) always uses
 * exactly that model, so a test never hides a problem.
 */
export function getChatRuntime(org, override = null) {
  const { _id, aiSettings } = plain(org);
  const cfg = { ...aiSettings.chat, ...override };
  if (!PROVIDERS[cfg.provider]?.chat) {
    throw new AIError(`"${cfg.provider}" cannot be used for chat. Pick a chat provider in Settings → AI Providers.`, { code: 'not_configured' });
  }
  if (!cfg.model) throw new AIError('No chat model selected. Choose one in Settings → AI Providers.', { code: 'not_configured' });
  const client = buildClient(org, cfg.provider);
  return {
    provider: cfg.provider,
    model: cfg.model,
    chat: ({ startWithinMs = 10_000, ...params }) =>
      chatWithBackup(
        {
          key: `${_id}/${cfg.provider}/${cfg.model}`,
          model: cfg.model,
          backupModel: override ? undefined : PROVIDERS[cfg.provider].backupChatModel,
          startWithinMs,
          run: (model, rest) => client.chat({ temperature: cfg.temperature ?? null, maxTokens: cfg.maxTokens ?? null, ...rest, model }),
        },
        params,
      ),
  };
}

export function getEmbeddingRuntime(org, override = {}) {
  const cfg = { ...plain(org).aiSettings.embedding, ...override };
  if (!PROVIDERS[cfg.provider]?.embedding) {
    throw new AIError(`"${cfg.provider}" cannot create embeddings. Pick an embedding provider in Settings → AI Providers.`, {
      code: 'not_configured',
    });
  }
  if (!cfg.model) throw new AIError('No embedding model selected. Choose one in Settings → AI Providers.', { code: 'not_configured' });
  const client = buildClient(org, cfg.provider);
  return {
    provider: cfg.provider,
    model: cfg.model,
    signature: embeddingSignature(cfg),
    embed: (texts, taskType = 'document') => client.embed({ model: cfg.model, texts, taskType, dimensions: cfg.dimensions || undefined }),
  };
}

/** Short, user-safe description of an AI failure (shown in the dashboard & preview). */
export function describeAIError(err) {
  if (!(err instanceof AIError)) return 'Unexpected error while generating a reply.';
  if (err.code === 'rate_limited') return `${err.message} — free tiers have per-minute/day limits; wait a bit or upgrade your plan.`;
  return err.message;
}
