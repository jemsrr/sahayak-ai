// Knowledge base of a single bot: /api/bots/:botId/knowledge
import { Router } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { z } from 'zod';
import { Chunk } from '../models/Chunk.js';
import { KnowledgeSource } from '../models/KnowledgeSource.js';
import { Organization } from '../models/Organization.js';
import { embeddingSignature } from '../services/ai/index.js';
import { extractFromFile, extractFromUrl } from '../services/rag/extract.js';
import { createKnowledgeSource, reindexSources, serializeSource } from '../services/rag/ingest.js';
import { badRequest, notFound } from '../utils/httpError.js';
import { findOrgBot } from '../utils/lookup.js';
import { validateBody } from '../utils/validate.js';

const router = Router({ mergeParams: true });
// defParamCharset: browsers send UTF-8 filenames (e.g. "કિંમત.pdf"); multer's default is latin1.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 }, defParamCharset: 'utf8' });

router.use(async (req, _res, next) => {
  req.bot = await findOrgBot(req.params.botId, req.user.org);
  next();
});

async function currentSignature(orgId) {
  const org = await Organization.findById(orgId);
  return embeddingSignature(org.toObject().aiSettings.embedding);
}

const createSource = (req, fields) => createKnowledgeSource({ org: req.user.org, bot: req.bot._id, ...fields });

router.get('/', async (req, res) => {
  const [sources, signature] = await Promise.all([
    KnowledgeSource.find({ bot: req.bot._id }).sort({ createdAt: -1 }).lean(),
    currentSignature(req.user.org),
  ]);
  res.json({
    sources: sources.map(serializeSource),
    embeddingSignature: signature,
    staleCount: sources.filter((s) => s.status === 'ready' && s.embeddingSignature !== signature).length,
  });
});

router.post('/file', upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose a file to upload.');
  const fileName = req.file.originalname;
  const { text } = await extractFromFile(req.file);
  const title = String(req.body?.title || '').trim().slice(0, 200) || fileName.replace(/\.[^.]+$/, '');
  const source = await createSource(req, {
    type: 'file',
    title,
    fileName,
    mimeType: req.file.mimetype,
    size: req.file.size,
    rawText: text,
  });
  res.status(201).json({ source: serializeSource(source) });
});

router.post('/url', validateBody(z.object({ url: z.string().trim().url('Enter a valid URL').max(2000) })), async (req, res) => {
  const { title, text, finalUrl } = await extractFromUrl(req.body.url);
  const source = await createSource(req, { type: 'url', title, url: finalUrl, rawText: text });
  res.status(201).json({ source: serializeSource(source) });
});

router.post(
  '/text',
  validateBody(
    z.object({
      title: z.string().trim().min(1, 'Add a title').max(200),
      content: z.string().trim().min(20, 'Add at least a sentence or two').max(200_000),
    }),
  ),
  async (req, res) => {
    const source = await createSource(req, { type: 'text', title: req.body.title, rawText: req.body.content });
    res.status(201).json({ source: serializeSource(source) });
  },
);

router.post('/reindex', async (req, res) => {
  const signature = await currentSignature(req.user.org);
  const queued = await reindexSources({
    bot: req.bot._id,
    $or: [{ status: 'ready', embeddingSignature: { $ne: signature } }, { status: 'failed' }],
  });
  res.json({ queued });
});

router.post('/:sourceId/retry', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.sourceId)) throw notFound('Source not found.');
  const queued = await reindexSources({ _id: req.params.sourceId, bot: req.bot._id });
  if (!queued) throw notFound('Source not found.');
  res.json({ queued });
});

router.delete('/:sourceId', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.sourceId)) throw notFound('Source not found.');
  const source = await KnowledgeSource.findOneAndDelete({ _id: req.params.sourceId, bot: req.bot._id });
  if (!source) throw notFound('Source not found.');
  await Chunk.deleteMany({ source: source._id });
  res.status(204).end();
});

export default router;
