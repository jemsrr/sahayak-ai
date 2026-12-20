// Voyage AI adapter — embeddings only.
import { AIError, chunkArray, requestJSON } from '../http.js';

const BASE_URL = 'https://api.voyageai.com/v1';
const PROVIDER = 'voyage';

export function createVoyageProvider({ apiKey }) {
  const headers = { Authorization: `Bearer ${apiKey}` };

  return {
    id: PROVIDER,

    async chat() {
      throw new AIError('Voyage AI only provides embeddings. Pick a different chat provider.', { provider: PROVIDER, code: 'not_configured' });
    },

    async embed({ model, texts, taskType = 'document', dimensions }) {
      const vectors = [];
      for (const batch of chunkArray(texts, 64)) {
        const json = await requestJSON(`${BASE_URL}/embeddings`, {
          headers,
          body: {
            model,
            input: batch,
            input_type: taskType === 'query' ? 'query' : 'document',
            ...(dimensions ? { output_dimension: dimensions } : {}),
          },
          provider: PROVIDER,
        });
        const data = [...(json.data || [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        vectors.push(...data.map((d) => d.embedding));
      }
      return vectors;
    },

    // Voyage has no public model-list endpoint; the UI falls back to suggestions.
    async listModels() {
      return [];
    },
  };
}
