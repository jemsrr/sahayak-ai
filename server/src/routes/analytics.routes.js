import { Router } from 'express';
import mongoose from 'mongoose';
import { Bot } from '../models/Bot.js';
import { Conversation } from '../models/Conversation.js';
import { KnowledgeSource } from '../models/KnowledgeSource.js';
import { Message } from '../models/Message.js';
import { Organization } from '../models/Organization.js';
import { getProviderCredentials, PROVIDERS } from '../services/ai/index.js';
import { DASHBOARD_LINKS, serializeConversation } from '../services/conversations.js';
import { toObjectId } from '../utils/lookup.js';

const router = Router();
const DAY_MS = 86_400_000;

function validTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

router.get('/overview', async (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
  const tz = validTimeZone(String(req.query.tz || 'UTC'));
  const org = toObjectId(req.user.org);
  const since = new Date(Date.now() - days * DAY_MS);
  const botFilter = mongoose.isValidObjectId(req.query.botId) ? { bot: toObjectId(req.query.botId) } : {};

  const convMatch = { org, isPreview: { $ne: true }, createdAt: { $gte: since }, ...botFilter };
  const wasHandedOff = { $cond: [{ $ifNull: ['$handedOffAt', false] }, 1, 0] };

  const [convTotals, dailyRows, msgTotals, recent, organization] = await Promise.all([
    Conversation.aggregate([
      { $match: convMatch },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          handoffs: { $sum: wasHandedOff },
          resolved: { $sum: { $cond: [{ $eq: ['$status', 'resolved'] }, 1, 0] } },
          // Empty (and left out of the average) until a teammate has replied to a chat that asked for a human.
          avgTeamReplyMs: { $avg: { $subtract: ['$firstAgentReplyAt', '$humanRequestedAt'] } },
        },
      },
    ]),
    Conversation.aggregate([
      { $match: convMatch },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: tz } },
          conversations: { $sum: 1 },
          handoffs: { $sum: wasHandedOff },
        },
      },
    ]),
    // Message-level stats include preview chats: they cost real tokens.
    Message.aggregate([
      { $match: { org, createdAt: { $gte: since }, ...botFilter } },
      {
        $group: {
          _id: null,
          visitorMessages: { $sum: { $cond: [{ $eq: ['$role', 'visitor'] }, 1, 0] } },
          aiMessages: {
            $sum: { $cond: [{ $and: [{ $eq: ['$role', 'ai'] }, { $ne: ['$isError', true] }, { $ne: ['$isGreeting', true] }] }, 1, 0] },
          },
          agentMessages: { $sum: { $cond: [{ $eq: ['$role', 'agent'] }, 1, 0] } },
          errors: { $sum: { $cond: [{ $eq: ['$isError', true] }, 1, 0] } },
          inputTokens: { $sum: { $ifNull: ['$usage.inputTokens', 0] } },
          outputTokens: { $sum: { $ifNull: ['$usage.outputTokens', 0] } },
          avgLatencyMs: { $avg: '$usage.latencyMs' },
          feedbackUp: { $sum: { $cond: [{ $eq: ['$feedback', 'up'] }, 1, 0] } },
          feedbackDown: { $sum: { $cond: [{ $eq: ['$feedback', 'down'] }, 1, 0] } },
        },
      },
    ]),
    Conversation.find({ org, ...botFilter }).sort({ lastMessageAt: -1 }).limit(6).populate(DASHBOARD_LINKS).lean(),
    Organization.findById(org),
  ]);

  // Fill gaps so the chart always has one bar per day.
  const byDay = new Map(dailyRows.map((r) => [r._id, r]));
  const formatDay = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const daily = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = formatDay.format(new Date(Date.now() - i * DAY_MS));
    const row = byDay.get(date);
    daily.push({ date, conversations: row?.conversations || 0, handoffs: row?.handoffs || 0 });
  }

  const conv = convTotals[0] || { total: 0, handoffs: 0, resolved: 0 };
  const msg = msgTotals[0] || {};

  const chatProvider = organization.toObject().aiSettings.chat.provider;
  const creds = getProviderCredentials(organization, chatProvider);
  const [hasBot, hasKnowledge, hasConversation] = await Promise.all([
    Bot.exists({ org }),
    KnowledgeSource.exists({ org }), // any source counts as "knowledge added" (it may still be indexing)
    Conversation.exists({ org }),
  ]);

  res.json({
    days,
    totals: {
      conversations: conv.total,
      handoffs: conv.handoffs,
      resolved: conv.resolved,
      aiResolutionRate: conv.total ? (conv.total - conv.handoffs) / conv.total : null,
      visitorMessages: msg.visitorMessages || 0,
      aiMessages: msg.aiMessages || 0,
      agentMessages: msg.agentMessages || 0,
      errors: msg.errors || 0,
      inputTokens: msg.inputTokens || 0,
      outputTokens: msg.outputTokens || 0,
      avgLatencyMs: msg.avgLatencyMs ? Math.round(msg.avgLatencyMs) : null,
      avgTeamReplyMs: conv.avgTeamReplyMs == null ? null : Math.round(conv.avgTeamReplyMs),
      feedbackUp: msg.feedbackUp || 0,
      feedbackDown: msg.feedbackDown || 0,
    },
    daily,
    recent: recent.map(serializeConversation),
    setup: {
      aiConfigured: PROVIDERS[chatProvider]?.needsKey ? Boolean(creds.apiKey) : Boolean(creds.baseUrl),
      hasBot: Boolean(hasBot),
      hasKnowledge: Boolean(hasKnowledge),
      hasConversation: Boolean(hasConversation),
    },
  });
});

export default router;
