// Finds the knowledge chunks most relevant to a question.
import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { Chunk } from '../../models/Chunk.js';
import { KnowledgeSource } from '../../models/KnowledgeSource.js';
import { dot, normalize } from './vector.js';

/**
 * @param {{ botId: any, query: string, embedding: { signature: string, embed: Function }, topK?: number }} params
 * @returns {Promise<Array<{ text: string, score: number, sourceId: any, title: string, url: string|null, type: string }>>}
 */
export async function retrieveContext({ botId, query, embedding, topK = 5 }) {
  if (!query?.trim()) return [];
  const bot = new mongoose.Types.ObjectId(String(botId));
  const scope = { bot, embeddingSignature: embedding.signature };

  // Skip the embedding API call entirely when this bot has no (compatible) knowledge yet.
  if (!(await Chunk.exists(scope))) return [];

  const [vector] = await embedding.embed([query], 'query');
  const queryVector = normalize(vector);

  let hits;
  if (env.vectorSearch === 'atlas') {
    hits = await Chunk.aggregate([
      {
        $vectorSearch: {
          index: env.atlasVectorIndex,
          path: 'embedding',
          queryVector,
          numCandidates: Math.max(100, topK * 20),
          limit: topK,
          filter: scope,
        },
      },
      { $project: { text: 1, source: 1, score: { $meta: 'vectorSearchScore' } } },
    ]);
  } else {
    // Brute-force cosine similarity — simple and exact; fine up to tens of thousands of chunks per bot.
    const chunks = await Chunk.find(scope).select('text source embedding').lean();
    hits = chunks
      .filter((c) => c.embedding.length === queryVector.length)
      .map((c) => ({ text: c.text, source: c.source, score: dot(queryVector, c.embedding) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  const sourceIds = [...new Set(hits.map((h) => String(h.source)))];
  const sources = await KnowledgeSource.find({ _id: { $in: sourceIds } }).select('title url type').lean();
  const byId = new Map(sources.map((s) => [String(s._id), s]));

  return hits
    .filter((h) => byId.has(String(h.source)))
    .map((h) => {
      const s = byId.get(String(h.source));
      return { text: h.text, score: Number(h.score.toFixed(4)), sourceId: s._id, title: s.title, url: s.url || null, type: s.type };
    });
}

// Search always returns the top chunks, even unrelated ones. Only sources scoring close to the best match are cited.
const CITATION_MARGIN = 0.07;

/** Collapses chunk hits into unique sources (best score first) for citations. */
export function uniqueSources(contexts, limit = 3) {
  const best = Math.max(...contexts.map((c) => c.score));
  const seen = new Map();
  for (const c of contexts) {
    if (c.score < best - CITATION_MARGIN) continue;
    const key = String(c.sourceId);
    if (!seen.has(key)) seen.set(key, { sourceId: c.sourceId, title: c.title, url: c.url, score: c.score });
  }
  return [...seen.values()].slice(0, limit);
}
