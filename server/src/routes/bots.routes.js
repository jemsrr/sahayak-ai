import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { Bot } from '../models/Bot.js';
import { BotAction } from '../models/BotAction.js';
import { Chunk } from '../models/Chunk.js';
import { Conversation } from '../models/Conversation.js';
import { KnowledgeSource } from '../models/KnowledgeSource.js';
import { Message } from '../models/Message.js';
import { findOrgBot, toObjectId } from '../utils/lookup.js';
import { validateBody } from '../utils/validate.js';

const router = Router();

export function serializeBot(b, stats = {}) {
  return {
    id: String(b._id),
    name: b.name,
    isActive: b.isActive,
    welcomeMessage: b.welcomeMessage,
    instructions: b.instructions,
    tone: b.tone,
    suggestedQuestions: b.suggestedQuestions,
    fallbackMessage: b.fallbackMessage,
    handoffEnabled: b.handoffEnabled,
    handoffMessage: b.handoffMessage,
    brandColor: b.brandColor,
    position: b.position,
    allowedDomains: b.allowedDomains,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    ...stats,
  };
}

const botFields = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60),
  isActive: z.boolean(),
  welcomeMessage: z.string().trim().max(500),
  instructions: z.string().trim().max(4000),
  tone: z.enum(['friendly', 'professional', 'concise']),
  suggestedQuestions: z.array(z.string().trim().min(1).max(120)).max(6),
  fallbackMessage: z.string().trim().min(1).max(500),
  handoffEnabled: z.boolean(),
  handoffMessage: z.string().trim().min(1).max(500),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #4f46e5'),
  position: z.enum(['right', 'left']),
  allowedDomains: z.array(z.string().trim().toLowerCase().min(1).max(253)).max(20),
});

router.get('/', async (req, res) => {
  const org = toObjectId(req.user.org);
  const [bots, sourceCounts, conversationCounts] = await Promise.all([
    Bot.find({ org }).sort({ createdAt: -1 }).lean(),
    KnowledgeSource.aggregate([{ $match: { org } }, { $group: { _id: '$bot', count: { $sum: 1 } } }]),
    Conversation.aggregate([{ $match: { org } }, { $group: { _id: '$bot', count: { $sum: 1 } } }]),
  ]);
  const toMap = (rows) => new Map(rows.map((r) => [String(r._id), r.count]));
  const sources = toMap(sourceCounts);
  const conversations = toMap(conversationCounts);
  res.json({
    bots: bots.map((b) =>
      serializeBot(b, { sourceCount: sources.get(String(b._id)) || 0, conversationCount: conversations.get(String(b._id)) || 0 }),
    ),
  });
});

router.post('/', validateBody(botFields.pick({ name: true })), async (req, res) => {
  const bot = await Bot.create({
    org: req.user.org,
    name: req.body.name,
    suggestedQuestions: ['What do you offer?', 'How can I contact support?'],
  });
  res.status(201).json({ bot: serializeBot(bot) });
});

router.get('/:botId', async (req, res) => {
  const bot = await findOrgBot(req.params.botId, req.user.org);
  res.json({ bot: serializeBot(bot) });
});

router.patch('/:botId', validateBody(botFields.partial()), async (req, res) => {
  const bot = await findOrgBot(req.params.botId, req.user.org);
  bot.set(req.body);
  await bot.save();
  res.json({ bot: serializeBot(bot) });
});

router.delete('/:botId', requireRole('owner', 'admin'), async (req, res) => {
  const bot = await findOrgBot(req.params.botId, req.user.org);
  await Promise.all([
    BotAction.deleteMany({ bot: bot._id }),
    Chunk.deleteMany({ bot: bot._id }),
    KnowledgeSource.deleteMany({ bot: bot._id }),
    Message.deleteMany({ bot: bot._id }),
    Conversation.deleteMany({ bot: bot._id }),
  ]);
  await bot.deleteOne();
  res.status(204).end();
});

export default router;
