// Knowledge ingestion: text -> chunks -> embeddings -> MongoDB.
import { Chunk } from '../../models/Chunk.js';
import { KnowledgeSource } from '../../models/KnowledgeSource.js';
import { Organization } from '../../models/Organization.js';
import { emitToOrg } from '../../sockets/index.js';
import { chunkArray, withRetry } from '../ai/http.js';
import { describeAIError, getEmbeddingRuntime } from '../ai/index.js';
import { chunkText } from './chunker.js';
import { normalize } from './vector.js';

const MAX_CHUNKS_PER_SOURCE = 2000;
const EMBED_BATCH = 50;

export function serializeSource(s) {
  return {
    id: String(s._id),
    type: s.type,
    title: s.title,
    url: s.url || null,
    fileName: s.fileName || null,
    size: s.size || null,
    charCount: s.charCount || 0,
    status: s.status,
    error: s.error || null,
    chunkCount: s.chunkCount || 0,
    embeddingSignature: s.embeddingSignature || null,
    processedAt: s.processedAt || null,
    createdAt: s.createdAt,
  };
}

const publish = (source) => emitToOrg(source.org, 'knowledge:updated', { botId: String(source.bot), source: serializeSource(source) });

// In-process FIFO queue: one source at a time keeps us inside free-tier rate limits.
// Roadmap: move to BullMQ + Redis when running several server instances.
let queueTail = Promise.resolve();
const queued = new Set();

export function enqueueIngestion(sourceId) {
  const id = String(sourceId);
  if (queued.has(id)) return;
  queued.add(id);
  queueTail = queueTail
    .then(() => ingestSource(id))
    .catch((err) => console.error('[ingest] unexpected error:', err))
    .finally(() => queued.delete(id));
}

/** Saves a new knowledge source, tells the dashboard, and queues it for indexing. */
export async function createKnowledgeSource({ org, bot, ...fields }) {
  const source = await KnowledgeSource.create({ org, bot, charCount: fields.rawText.length, status: 'pending', ...fields });
  publish(source);
  enqueueIngestion(source._id);
  return source;
}

export async function ingestSource(sourceId) {
  const source = await KnowledgeSource.findById(sourceId).select('+rawText');
  if (!source) return; // deleted while waiting in the queue
  const org = await Organization.findById(source.org);
  if (!org) return;

  source.status = 'processing';
  source.error = undefined;
  await source.save();
  publish(source);

  try {
    const embedding = getEmbeddingRuntime(org);
    const chunks = chunkText(source.rawText);
    if (!chunks.length) throw new Error('No readable text found in this source.');
    if (chunks.length > MAX_CHUNKS_PER_SOURCE) {
      throw new Error(`This source is too large (${chunks.length} chunks; max ${MAX_CHUNKS_PER_SOURCE}). Split it into smaller files.`);
    }

    // Prefixing the title gives each chunk context ("Refund policy — ...") and improves retrieval.
    const inputs = chunks.map((chunk) => `${source.title}\n\n${chunk}`);
    const vectors = [];
    for (const batch of chunkArray(inputs, EMBED_BATCH)) {
      vectors.push(...(await withRetry(() => embedding.embed(batch, 'document'), { retries: 4, baseDelayMs: 5000 })));
    }
    if (vectors.length !== chunks.length || vectors.some((v) => !Array.isArray(v) || !v.length)) {
      throw new Error('The embedding provider returned an unexpected response.');
    }

    if (!(await KnowledgeSource.exists({ _id: source._id }))) return; // deleted mid-way
    await Chunk.deleteMany({ source: source._id });
    await Chunk.insertMany(
      chunks.map((text, i) => ({
        org: source.org,
        bot: source.bot,
        source: source._id,
        position: i,
        text,
        embedding: normalize(vectors[i]),
        embeddingSignature: embedding.signature,
      })),
    );

    source.status = 'ready';
    source.chunkCount = chunks.length;
    source.embeddingSignature = embedding.signature;
    source.processedAt = new Date();
  } catch (err) {
    console.warn(`[ingest] "${source.title}" failed:`, err.message);
    source.status = 'failed';
    source.error = (err.name === 'AIError' ? describeAIError(err) : err.message).slice(0, 500);
  }

  try {
    await source.save();
    publish(source);
  } catch (err) {
    if (err.name !== 'DocumentNotFoundError') throw err; // deleted while processing — nothing to update
  }
}

/** Marks matching sources as pending and queues them again (used after an embedding-model change). */
export async function reindexSources(filter) {
  const sources = await KnowledgeSource.find(filter).select('_id').lean();
  if (!sources.length) return 0;
  await KnowledgeSource.updateMany({ _id: { $in: sources.map((s) => s._id) } }, { $set: { status: 'pending' }, $unset: { error: 1 } });
  for (const s of await KnowledgeSource.find({ _id: { $in: sources.map((x) => x._id) } })) {
    publish(s);
    enqueueIngestion(s._id);
  }
  return sources.length;
}

/** On boot, pick up anything that was pending/processing when the server stopped. */
export async function resumePendingIngestion() {
  const stuck = await KnowledgeSource.find({ status: { $in: ['pending', 'processing'] } }).select('_id').lean();
  stuck.forEach((s) => enqueueIngestion(s._id));
  if (stuck.length) console.log(`↻ Resuming ingestion for ${stuck.length} knowledge source(s)`);
}
