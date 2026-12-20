// AI insights for one bot: /api/bots/:botId/insights
//   knowledge gaps (questions the bot couldn't answer) and suggested widget questions.
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { aiAssistLimiter } from '../middleware/rateLimits.js';
import { Bot } from '../models/Bot.js';
import { Message } from '../models/Message.js';
import { Organization } from '../models/Organization.js';
import { findKnowledgeGaps } from '../services/assist/gaps.js';
import { suggestQuestions } from '../services/assist/questions.js';
import { createKnowledgeSource, serializeSource } from '../services/rag/ingest.js';
import { notFound } from '../utils/httpError.js';
import { findOrgBot } from '../utils/lookup.js';
import { validateBody } from '../utils/validate.js';

const router = Router({ mergeParams: true });

router.use(async (req, _res, next) => {
  req.bot = await findOrgBot(req.params.botId, req.user.org);
  next();
});

export function serializeGapReport(report) {
  if (!report?.generatedAt) return null;
  return {
    generatedAt: report.generatedAt,
    days: report.days,
    analyzedQuestions: report.analyzedQuestions || 0,
    gaps: (report.gaps || []).map((g) => ({
      id: String(g._id),
      topic: g.topic || '',
      question: g.question,
      examples: g.examples || [],
      count: g.count || 1,
      draftAnswer: g.draftAnswer || '',
      status: g.status || 'open',
      sourceId: g.sourceId ? String(g.sourceId) : null,
    })),
  };
}

// The report lives on the bot; saving it must not bump the bot's "updated" time.
async function saveReport(bot, report) {
  await Bot.updateOne({ _id: bot._id }, { $set: { gapReport: report } }, { timestamps: false });
  return (await Bot.findById(bot._id).select('gapReport').lean()).gapReport;
}

function findGap(bot, gapId) {
  const gap = mongoose.isValidObjectId(gapId) ? bot.gapReport?.gaps?.find((g) => String(g._id) === gapId) : null;
  if (!gap) throw notFound('That gap is no longer in the report. Run the analysis again.');
  return gap;
}

// Once a gap is answered or dismissed, later analyses skip the customer questions behind it,
// so it doesn't come back while those old chats are still inside the analysis period.
async function markReviewed(req, gap) {
  if (!gap.messageIds?.length) return;
  await Message.updateMany({ _id: { $in: gap.messageIds }, org: req.user.org }, { $set: { gapReviewedAt: new Date() } });
}

router.get('/gaps', (req, res) => {
  res.json({ report: serializeGapReport(req.bot.gapReport) });
});

// Runs a new analysis over the last N days of chats (one AI call).
router.post('/gaps', aiAssistLimiter, validateBody(z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30) })), async (req, res) => {
  const org = await Organization.findById(req.user.org);
  const report = await findKnowledgeGaps({ org, bot: req.bot, days: req.body.days });
  res.json({ report: serializeGapReport(await saveReport(req.bot, report)) });
});

// Answers a gap: the answer becomes a knowledge source, so the bot knows it from now on.
router.post(
  '/gaps/:gapId/answer',
  validateBody(
    z.object({
      question: z.string().trim().min(3, 'Add the question').max(200),
      answer: z.string().trim().min(5, 'Write the answer').max(20_000),
    }),
  ),
  async (req, res) => {
    const gap = findGap(req.bot, req.params.gapId);
    const { question, answer } = req.body;
    const source = await createKnowledgeSource({
      org: req.user.org,
      bot: req.bot._id,
      type: 'text',
      title: question,
      rawText: `Q: ${question}\nA: ${answer}`,
    });
    await Bot.updateOne(
      { _id: req.bot._id, 'gapReport.gaps._id': gap._id },
      { $set: { 'gapReport.gaps.$.status': 'answered', 'gapReport.gaps.$.sourceId': source._id } },
      { timestamps: false },
    );
    await markReviewed(req, gap);
    const fresh = await Bot.findById(req.bot._id).select('gapReport').lean();
    res.status(201).json({ report: serializeGapReport(fresh.gapReport), source: serializeSource(source) });
  },
);

// Hides a gap that isn't worth answering.
router.post('/gaps/:gapId/dismiss', async (req, res) => {
  const gap = findGap(req.bot, req.params.gapId);
  await Bot.updateOne({ _id: req.bot._id, 'gapReport.gaps._id': gap._id }, { $set: { 'gapReport.gaps.$.status': 'dismissed' } }, { timestamps: false });
  await markReviewed(req, gap);
  const fresh = await Bot.findById(req.bot._id).select('gapReport').lean();
  res.json({ report: serializeGapReport(fresh.gapReport) });
});

// Suggests quick-reply questions for the widget from the bot's knowledge. Nothing is saved.
router.post('/suggested-questions', aiAssistLimiter, async (req, res) => {
  const org = await Organization.findById(req.user.org);
  res.json({ questions: await suggestQuestions({ org, bot: req.bot }) });
});

export default router;
