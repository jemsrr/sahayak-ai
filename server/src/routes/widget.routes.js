// Public API used by the embeddable chat widget (no login — visitors authenticate per conversation).
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { widgetCreateLimiter, widgetMessageLimiter } from '../middleware/rateLimits.js';
import { Bot } from '../models/Bot.js';
import { BotAction } from '../models/BotAction.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { Organization } from '../models/Organization.js';
import { describeAIError } from '../services/ai/index.js';
import { generateReply } from '../services/chat/agent.js';
import {
  addMessage,
  changeStatus,
  emitConversationUpdate,
  openPendingAction,
  serializeMessage,
  serializePendingAction,
} from '../services/conversations.js';
import { uniqueSources } from '../services/rag/retriever.js';
import { randomToken, sha256 } from '../utils/crypto.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../utils/httpError.js';
import { validateBody } from '../utils/validate.js';

const router = Router();
const forVisitor = (m) => serializeMessage(m, { forVisitor: true });

function isOriginAllowed(bot, origin) {
  if (!origin || !bot.allowedDomains?.length) return true;
  if (env.clientUrls.includes(origin) || new URL(env.publicServerUrl).origin === origin) return true; // dashboard preview / demo page
  let host;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  return bot.allowedDomains.some((entry) => {
    const domain = entry.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\*\./, '');
    return host === domain || host.endsWith(`.${domain}`);
  });
}

async function loadActiveBot(botId, req) {
  if (!mongoose.isValidObjectId(botId)) throw notFound('This chat is not available.');
  const bot = await Bot.findById(botId);
  if (!bot || !bot.isActive) throw notFound('This chat is not available.');
  if (!isOriginAllowed(bot, req.get('origin'))) throw forbidden('This chat is not enabled for this website.');
  return bot;
}

const withBot = async (req, _res, next) => {
  req.bot = await loadActiveBot(req.params.botId, req);
  next();
};

const withConversation = async (req, _res, next) => {
  const token = req.get('x-conversation-token');
  if (!mongoose.isValidObjectId(req.params.id) || !token) throw unauthorized('Invalid conversation.');
  const conversation = await Conversation.findById(req.params.id).select('+tokenHash');
  if (!conversation || conversation.tokenHash !== sha256(token)) throw unauthorized('Invalid conversation.');
  req.bot = await loadActiveBot(conversation.bot, req);
  req.conversation = conversation;
  next();
};

const publicBotConfig = (bot) => ({
  id: String(bot._id),
  name: bot.name,
  welcomeMessage: bot.welcomeMessage,
  suggestedQuestions: bot.suggestedQuestions,
  brandColor: bot.brandColor,
  position: bot.position,
  handoffEnabled: bot.handoffEnabled,
});

router.get('/bots/:botId/config', withBot, (req, res) => {
  res.json({ bot: publicBotConfig(req.bot) });
});

router.post(
  '/bots/:botId/conversations',
  widgetCreateLimiter,
  withBot,
  validateBody(
    z.object({
      visitorId: z.string().trim().max(64).optional(),
      pageUrl: z.string().trim().max(500).optional(),
      preview: z.boolean().optional(),
    }),
  ),
  async (req, res) => {
    const token = randomToken();
    const conversation = await Conversation.create({
      org: req.bot.org,
      bot: req.bot._id,
      visitorId: req.body.visitorId?.replace(/[^\w-]/g, '') || randomToken(8),
      tokenHash: sha256(token),
      isPreview: Boolean(req.body.preview),
      meta: { pageUrl: req.body.pageUrl || '', userAgent: String(req.get('user-agent') || '').slice(0, 300) },
    });
    const messages = [];
    if (req.bot.welcomeMessage) {
      const { message } = await addMessage(conversation, { role: 'ai', content: req.bot.welcomeMessage, isGreeting: true });
      messages.push(forVisitor(message));
    }
    res.status(201).json({ conversation: { id: String(conversation._id), status: conversation.status }, token, messages });
  },
);

router.get('/conversations/:id', withConversation, async (req, res) => {
  const messages = await Message.find({ conversation: req.conversation._id }).sort({ createdAt: 1 }).limit(300).lean();
  res.json({
    conversation: { id: String(req.conversation._id), status: req.conversation.status },
    messages: messages.map(forVisitor),
    pendingAction: serializePendingAction(req.conversation),
  });
});

/**
 * Writes the AI's reply to the response as Server-Sent Events:
 *   event: message {message}   — the stored visitor message or system note that started this reply
 *   event: action  {name}      — the AI started an action, e.g. "Check order status"
 *   event: token   {text}      — reply text as it is generated
 *   event: done    {message, status, pendingAction}   — pendingAction: show Confirm buttons for it
 *   event: error   {message, detail?}
 */
async function streamReply({ bot, conversation, res, startedBy, confirmed = null }) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (event, data) => {
    if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  send('message', { message: forVisitor(startedBy) });

  try {
    const [org, recent, actions] = await Promise.all([
      Organization.findById(bot.org),
      Message.find({ conversation: conversation._id }).sort({ createdAt: -1 }).limit(30).lean(),
      BotAction.find({ bot: bot._id, enabled: true }).sort({ createdAt: 1 }).lean(),
    ]);
    const reply = await generateReply({
      org,
      bot,
      history: recent.reverse(),
      actions,
      pending: openPendingAction(conversation),
      confirmed,
      onText: (text) => send('token', { text }),
      onAction: (name) => send('action', { name }),
    });
    const { message: aiMessage } = await addMessage(conversation, {
      role: 'ai',
      content: reply.text,
      sources: uniqueSources(reply.contexts),
      usage: reply.usage,
      ...(reply.actionRuns.length && { actions: reply.actionRuns }),
      ...(reply.retrievalError && { errorDetail: `Knowledge search failed: ${describeAIError(reply.retrievalError)}` }),
    });
    if (reply.ask) {
      const { action, values, details } = reply.ask;
      const pendingAction = { id: randomToken(12), actionId: action._id, name: action.name, values, details, createdAt: new Date() };
      // If a teammate took the chat over in the meantime, there is nothing left to confirm.
      const saved = await Conversation.updateOne({ _id: conversation._id, status: 'ai' }, { $set: { pendingAction } });
      conversation.pendingAction = saved.modifiedCount ? pendingAction : undefined;
    }
    if (reply.handoff) await changeStatus(conversation, 'human', { reason: reply.handoff.reason });
    send('done', { message: forVisitor(aiMessage), status: conversation.status, pendingAction: serializePendingAction(conversation) });
  } catch (err) {
    console.warn('[widget] reply failed:', err.message);
    const detail = describeAIError(err);
    const { message: errorMessage } = await addMessage(conversation, {
      role: 'ai',
      content: "Sorry — I'm having trouble answering right now. Please try again in a moment.",
      isError: true,
      errorDetail: detail,
      ...(err.actionRuns?.length && { actions: err.actionRuns }),
    }).catch(() => ({ message: null }));
    send('error', {
      message: errorMessage ? forVisitor(errorMessage) : null,
      detail: conversation.isPreview ? detail : undefined, // detailed reason only in the dashboard preview
    });
  }
  res.end();
}

// Visitor sends a message. In AI mode the reply is streamed back (see streamReply).
router.post('/conversations/:id/messages', widgetMessageLimiter, withConversation, async (req, res) => {
  const content = String(req.body?.content ?? '').trim().slice(0, 2000);
  if (!content) throw badRequest('Message cannot be empty.');
  const { bot, conversation } = req;

  if (conversation.status === 'resolved') await changeStatus(conversation, 'ai', { note: false }); // visitor came back
  const { message } = await addMessage(conversation, { role: 'visitor', content });

  if (conversation.status === 'human') {
    // A teammate is handling this chat — they'll answer via the inbox.
    return res.json({ message: forVisitor(message), status: 'human' });
  }
  await streamReply({ bot, conversation, res, startedBy: message });
});

// Visitor presses Confirm or "No, thanks" for an action the AI asked about. This button is the only
// way such an action can run: nothing the AI writes can trigger it.
router.post(
  '/conversations/:id/action',
  widgetMessageLimiter,
  withConversation,
  validateBody(z.object({ id: z.string().max(64), decision: z.enum(['confirm', 'decline']) })),
  async (req, res) => {
    const { bot, conversation } = req;
    const { id, decision } = req.body;
    // Taking it out of the database in one step means a double click can't run it twice.
    const before = await Conversation.findOneAndUpdate({ _id: conversation._id, 'pendingAction.id': id }, { $unset: { pendingAction: 1 } }).lean();
    conversation.pendingAction = undefined;
    const pending = before && openPendingAction(before);
    if (!pending) throw conflict('This request is no longer open. Please ask again.');

    if (decision === 'decline') {
      const { message } = await addMessage(conversation, { role: 'system', content: `Not done: ${pending.name}. Nothing was changed.` });
      return res.json({ message: forVisitor(message), status: conversation.status });
    }

    const action = await BotAction.findOne({ _id: pending.actionId, bot: bot._id, enabled: true }).lean();
    // Run exactly what the visitor agreed to, or nothing.
    if (!action || action.updatedAt > pending.createdAt) throw conflict('This option has changed. Please ask again.');
    const { message } = await addMessage(conversation, { role: 'system', content: `Confirmed: ${pending.name}` });
    await streamReply({ bot, conversation, res, startedBy: message, confirmed: { action, values: pending.values || {} } });
  },
);

router.post('/conversations/:id/handoff', withConversation, async (req, res) => {
  if (!req.bot.handoffEnabled) throw badRequest('Live agents are not available for this chat.');
  if (req.conversation.status !== 'human') {
    await changeStatus(req.conversation, 'human', { reason: 'Visitor asked to talk to a human' });
  }
  res.json({ status: 'human' });
});

router.post(
  '/conversations/:id/contact',
  withConversation,
  validateBody(z.object({ name: z.string().trim().max(80).optional(), email: z.string().trim().toLowerCase().email('Enter a valid email').max(120) })),
  async (req, res) => {
    req.conversation.visitorEmail = req.body.email;
    if (req.body.name) req.conversation.visitorName = req.body.name;
    await req.conversation.save();
    await emitConversationUpdate(req.conversation._id);
    res.json({ ok: true });
  },
);

router.post(
  '/conversations/:id/messages/:messageId/feedback',
  withConversation,
  validateBody(z.object({ value: z.enum(['up', 'down']).nullable() })),
  async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.messageId)) throw notFound('Message not found.');
    const message = await Message.findOneAndUpdate(
      // Only real AI answers can be rated — not the welcome message or error notices.
      { _id: req.params.messageId, conversation: req.conversation._id, role: 'ai', isGreeting: { $ne: true }, isError: { $ne: true } },
      { $set: { feedback: req.body.value } },
      { returnDocument: 'after' },
    );
    if (!message) throw notFound('Message not found.');
    res.json({ ok: true, feedback: message.feedback });
  },
);

export default router;
