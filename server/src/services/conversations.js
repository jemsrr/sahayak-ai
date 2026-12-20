// Conversation helpers shared by the widget (visitor) and dashboard (agent) APIs.
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { emitToOrg, emitToVisitor } from '../sockets/index.js';
import { generateInsightsInBackground } from './assist/insights.js';

const PREVIEW_LENGTH = 140;
const PENDING_ACTION_TTL_MS = 30 * 60_000;

export function serializeMessage(m, { forVisitor = false } = {}) {
  const base = {
    id: String(m._id),
    role: m.role,
    content: m.content,
    createdAt: m.createdAt,
    feedback: m.feedback ?? null,
  };
  if (m.isGreeting) base.isGreeting = true;
  if (m.isError) base.isError = true; // the visitor sees the flag (not the detail) so the widget hides 👍/👎
  if (m.role === 'agent') base.agentName = m.agent?.name || 'Support team';
  if (forVisitor) {
    // Visitors only see sources that are public links.
    const links = (m.sources || []).filter((s) => s.url).map((s) => ({ title: s.title, url: s.url }));
    if (links.length) base.sources = links;
    return base;
  }
  return {
    ...base,
    sources: m.sources || [],
    actions: m.actions || [],
    usage: m.usage?.model ? m.usage : null,
    isError: Boolean(m.isError),
    errorDetail: m.errorDetail || null,
  };
}

export function serializeConversation(c) {
  const bot = c.bot && typeof c.bot === 'object' && c.bot.name ? c.bot : null;
  return {
    id: String(c._id),
    bot: bot ? { id: String(bot._id), name: bot.name, brandColor: bot.brandColor } : { id: String(c.bot) },
    visitorId: c.visitorId,
    visitorName: c.visitorName || null,
    visitorEmail: c.visitorEmail || null,
    status: c.status,
    handoffReason: c.handoffReason || null,
    handedOffAt: c.handedOffAt || null,
    resolvedAt: c.resolvedAt || null,
    lastMessageAt: c.lastMessageAt,
    lastMessagePreview: c.lastMessagePreview || '',
    messageCount: c.messageCount || 0,
    unreadCount: c.unreadCount || 0,
    isPreview: Boolean(c.isPreview),
    meta: c.meta || {},
    insights: c.insights?.summary
      ? {
          summary: c.insights.summary,
          sentiment: c.insights.sentiment || 'neutral',
          topic: c.insights.topic || '',
          nextStep: c.insights.nextStep || '',
          generatedAt: c.insights.generatedAt,
          outdated: (c.messageCount || 0) > (c.insights.messageCount || 0),
        }
      : null,
    createdAt: c.createdAt,
  };
}

/** The action waiting for the visitor's Confirm, or null if there is none or it's too old. */
export function openPendingAction(c) {
  const pending = c.status === 'ai' ? c.pendingAction : null;
  return pending?.id && Date.now() - new Date(pending.createdAt).getTime() < PENDING_ACTION_TTL_MS ? pending : null;
}

export function serializePendingAction(c) {
  const pending = openPendingAction(c);
  return pending && { id: pending.id, name: pending.name, details: pending.details.map(({ label, value }) => ({ label, value })) };
}

async function loadForDashboard(conversationId) {
  return Conversation.findById(conversationId).populate('bot', 'name brandColor').lean();
}

export async function emitConversationUpdate(conversationId) {
  const fresh = await loadForDashboard(conversationId);
  if (fresh) emitToOrg(fresh.org, 'conversation:updated', { conversation: serializeConversation(fresh) });
  return fresh;
}

/** Stores a message, updates the conversation summary and notifies dashboard + visitor in real time. */
export async function addMessage(conversation, fields) {
  const message = await Message.create({
    org: conversation.org,
    bot: conversation.bot?._id || conversation.bot,
    conversation: conversation._id,
    ...fields,
  });

  const update = { $inc: { messageCount: 1 }, $set: { lastMessageAt: message.createdAt } };
  if (fields.role !== 'system') update.$set.lastMessagePreview = fields.content.slice(0, PREVIEW_LENGTH);
  if (fields.role === 'visitor' && conversation.status === 'human') update.$inc.unreadCount = 1;
  await Conversation.updateOne({ _id: conversation._id }, update);

  const fresh = await loadForDashboard(conversation._id);
  emitToOrg(conversation.org, 'message:new', {
    conversation: fresh ? serializeConversation(fresh) : null,
    message: serializeMessage(message),
  });
  if (fields.role === 'agent' || fields.role === 'system') {
    emitToVisitor(conversation._id, 'message:new', { message: serializeMessage(message, { forVisitor: true }) });
  }
  return { message, conversation: fresh };
}

const STATUS_NOTES = {
  human: ({ agentName }) =>
    agentName ? `${agentName} joined the conversation.` : 'Transferred to a human agent — someone from the team will reply here shortly.',
  ai: () => 'The AI assistant is back in this conversation.',
  resolved: () => 'This conversation was marked as resolved.',
};

/**
 * Changes who handles the conversation (ai | human | resolved), records a system note and notifies everyone.
 * Mutates and returns `conversation`.
 */
export async function changeStatus(conversation, status, { agent, reason, note = true } = {}) {
  if (conversation.status === status) return conversation;
  const set = { status };
  if (status === 'human') {
    set.handedOffAt = conversation.handedOffAt || new Date();
    if (reason) set.handoffReason = reason;
    if (agent) set.assignedTo = agent.id;
  }
  if (status === 'resolved') {
    set.resolvedAt = new Date();
    set.unreadCount = 0;
  }
  if (status === 'ai') set.unreadCount = 0;

  // A request to confirm belongs to the AI's part of the chat, so it ends when the status changes.
  await Conversation.updateOne({ _id: conversation._id }, { $set: set, $unset: { pendingAction: 1 } });
  Object.assign(conversation, set, { pendingAction: undefined });

  emitToVisitor(conversation._id, 'conversation:status', { status, agentName: agent?.name || null });
  if (note) await addMessage(conversation, { role: 'system', content: STATUS_NOTES[status]({ agentName: agent?.name }) });
  else await emitConversationUpdate(conversation._id);

  // The AI or the visitor asked for a human: prepare a summary so whoever picks it up can catch up at a glance.
  // (Skipped when an agent takes over themselves — they are already reading the chat.)
  if (status === 'human' && !agent) generateInsightsInBackground(conversation._id);
  return conversation;
}
