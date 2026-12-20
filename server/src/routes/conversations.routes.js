// Agent inbox API.
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { aiAssistLimiter } from '../middleware/rateLimits.js';
import { Bot } from '../models/Bot.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { Organization } from '../models/Organization.js';
import { polishReply, suggestReply } from '../services/assist/copilot.js';
import { generateInsights } from '../services/assist/insights.js';
import {
  addMessage,
  changeStatus,
  emitConversationUpdate,
  serializeConversation,
  serializeMessage,
} from '../services/conversations.js';
import { findOrgConversation, toObjectId } from '../utils/lookup.js';
import { validateBody } from '../utils/validate.js';

const router = Router();
const PAGE_SIZE = 30;

router.get('/', async (req, res) => {
  const { status, botId } = req.query;
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const filter = { org: req.user.org };
  if (['ai', 'human', 'resolved'].includes(status)) filter.status = status;
  if (botId && mongoose.isValidObjectId(botId)) filter.bot = botId;

  const [items, total] = await Promise.all([
    Conversation.find(filter)
      .sort({ lastMessageAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate('bot', 'name brandColor')
      .lean(),
    Conversation.countDocuments(filter),
  ]);
  res.json({ conversations: items.map(serializeConversation), total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) });
});

router.get('/counts', async (req, res) => {
  const rows = await Conversation.aggregate([
    { $match: { org: toObjectId(req.user.org) } },
    { $group: { _id: '$status', count: { $sum: 1 }, unread: { $sum: '$unreadCount' } } },
  ]);
  const counts = { ai: 0, human: 0, resolved: 0, all: 0, unread: 0 };
  for (const r of rows) {
    counts[r._id] = r.count;
    counts.all += r.count;
    counts.unread += r.unread;
  }
  res.json(counts);
});

router.get('/:id', async (req, res) => {
  const conversation = await findOrgConversation(req.params.id, req.user.org);
  const messages = await Message.find({ conversation: conversation._id }).sort({ createdAt: 1 }).limit(500).lean();
  let fresh;
  if (conversation.unreadCount) {
    await Conversation.updateOne({ _id: conversation._id }, { $set: { unreadCount: 0 } });
    fresh = await emitConversationUpdate(conversation._id); // clears the unread badge for every teammate
  } else {
    fresh = await Conversation.findById(conversation._id).populate('bot', 'name brandColor').lean();
  }
  res.json({ conversation: serializeConversation(fresh), messages: messages.map((m) => serializeMessage(m)) });
});

// Agent reply — automatically takes the conversation over from the AI.
router.post('/:id/messages', validateBody(z.object({ content: z.string().trim().min(1, 'Write a message').max(4000) })), async (req, res) => {
  const conversation = await findOrgConversation(req.params.id, req.user.org);
  const agent = { id: req.user.id, name: req.user.name };
  if (conversation.status !== 'human') await changeStatus(conversation, 'human', { agent, reason: conversation.handoffReason || 'Agent joined' });
  const { message } = await addMessage(conversation, { role: 'agent', content: req.body.content, agent });
  await Conversation.updateOne({ _id: conversation._id }, { $set: { unreadCount: 0 } });
  res.status(201).json({ message: serializeMessage(message) });
});

// Take over (human) · hand back to AI (ai) · close (resolved)
router.patch('/:id', validateBody(z.object({ status: z.enum(['ai', 'human', 'resolved']) })), async (req, res) => {
  const conversation = await findOrgConversation(req.params.id, req.user.org);
  const agent = { id: req.user.id, name: req.user.name };
  await changeStatus(conversation, req.body.status, { agent: req.body.status === 'human' ? agent : undefined });
  const fresh = await Conversation.findById(conversation._id).populate('bot', 'name brandColor').lean();
  res.json({ conversation: serializeConversation(fresh) });
});

// ---------- AI assist (agent copilot + insights) ----------

async function loadForAssist(req) {
  const conversation = await findOrgConversation(req.params.id, req.user.org);
  const [org, bot, messages] = await Promise.all([
    Organization.findById(req.user.org),
    Bot.findById(conversation.bot),
    Message.find({ conversation: conversation._id }).sort({ createdAt: 1 }).limit(300).lean(),
  ]);
  return { conversation, org, bot, messages };
}

// Drafts the agent's next reply from the knowledge base + conversation. Nothing is sent to the visitor.
router.post('/:id/assist/suggest', aiAssistLimiter, async (req, res) => {
  const { org, bot, messages } = await loadForAssist(req);
  res.json(await suggestReply({ org, bot, messages, agentName: req.user.name }));
});

// Rewrites the agent's draft: grammar, tone, and the customer's language.
router.post(
  '/:id/assist/polish',
  aiAssistLimiter,
  validateBody(z.object({ text: z.string().trim().min(1, 'Write a draft first').max(4000) })),
  async (req, res) => {
    const { org, messages } = await loadForAssist(req);
    res.json(await polishReply({ org, messages, draft: req.body.text }));
  },
);

// (Re)generates the AI summary, sentiment, topic and next step.
router.post('/:id/insights', aiAssistLimiter, async (req, res) => {
  const conversation = await findOrgConversation(req.params.id, req.user.org);
  const fresh = await generateInsights(conversation._id);
  res.json({ conversation: serializeConversation(fresh) });
});

router.delete('/:id', requireRole('owner', 'admin'), async (req, res) => {
  const conversation = await findOrgConversation(req.params.id, req.user.org);
  await Message.deleteMany({ conversation: conversation._id });
  await conversation.deleteOne();
  res.status(204).end();
});

export default router;
