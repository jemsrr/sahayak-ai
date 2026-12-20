// Tenant-scoped lookups: every query is filtered by the caller's organization.
import mongoose from 'mongoose';
import { Bot } from '../models/Bot.js';
import { Conversation } from '../models/Conversation.js';
import { notFound } from './httpError.js';

export const toObjectId = (id) => new mongoose.Types.ObjectId(String(id));

export async function findOrgBot(botId, orgId) {
  if (!mongoose.isValidObjectId(botId)) throw notFound('Bot not found.');
  const bot = await Bot.findOne({ _id: botId, org: orgId });
  if (!bot) throw notFound('Bot not found.');
  return bot;
}

export async function findOrgConversation(conversationId, orgId) {
  if (!mongoose.isValidObjectId(conversationId)) throw notFound('Conversation not found.');
  const conversation = await Conversation.findOne({ _id: conversationId, org: orgId });
  if (!conversation) throw notFound('Conversation not found.');
  return conversation;
}
