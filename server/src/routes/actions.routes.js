// AI actions for one bot: /api/bots/:botId/actions
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireRole } from '../middleware/auth.js';
import { aiAssistLimiter } from '../middleware/rateLimits.js';
import { ACTION_METHODS, BotAction, INPUT_TYPES } from '../models/BotAction.js';
import { Message } from '../models/Message.js';
import { runAction } from '../services/actions/index.js';
import { PLACEHOLDER, placeholdersIn, readInputs } from '../services/actions/request.js';
import { decryptSecret, encryptSecret, maskSecret } from '../utils/crypto.js';
import { badRequest, notFound } from '../utils/httpError.js';
import { findOrgBot, toObjectId } from '../utils/lookup.js';
import { assertPublicHost } from '../utils/network.js';
import { validateBody } from '../utils/validate.js';

const router = Router({ mergeParams: true });
const canManage = requireRole('owner', 'admin');
const MAX_ACTIONS = 10; // models choose worse between many tools, and every tool costs tokens
const STATS_DAYS = 30;
const BLOCKED_HEADERS = new Set(['host', 'content-length', 'transfer-encoding', 'connection', 'upgrade', 'te', 'trailer', 'expect']);

const actionFields = z.object({
  name: z.string().trim().min(2, 'Enter a name').max(60),
  description: z.string().trim().min(10, 'Describe when the bot should use this (at least 10 characters)').max(500),
  method: z.enum(ACTION_METHODS),
  url: z.string().trim().min(1, 'Enter the API URL').max(1000),
  headers: z
    .array(
      z.object({
        name: z.string().trim().regex(/^[A-Za-z0-9-]{1,80}$/, 'Header names can use letters, numbers and "-"'),
        // Empty = keep the saved value.
        value: z.string().trim().max(2000).regex(/^[\x20-\x7e]*$/, 'Header values can only use plain characters').default(''),
      }),
    )
    .max(10),
  inputs: z
    .array(
      z.object({
        name: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/, 'Detail names can use letters, numbers and "_", starting with a letter'),
        type: z.enum(INPUT_TYPES),
        description: z.string().trim().max(200).default(''),
        required: z.boolean().default(true),
      }),
    )
    .max(10),
  responseFields: z.array(z.string().trim().regex(/^[^.\s]+(\.[^.\s]+)*$/, 'Use names like status or order.status').max(120)).max(40),
  requireConfirmation: z.boolean(),
  enabled: z.boolean(),
});

const repeated = (names) => names.find((name, i) => names.indexOf(name) !== i);

/** Checks what single-field rules can't: that the parts of the action fit together. Returns the URL's origin. */
async function checkDefinition({ url: template, inputs, headers }) {
  const host = template.match(/^https?:\/\/([^/?#]*)/i)?.[1];
  if (!host) throw badRequest('The URL must start with https://');
  if (/[{}@\\]/.test(host)) throw badRequest('The website part of the URL must be fixed: {{details}} can only be used after it.');
  let url;
  try {
    url = new URL(template.replace(PLACEHOLDER, 'x'));
  } catch {
    throw badRequest('Enter a valid URL, e.g. https://api.example.com/orders/{{order_number}}');
  }
  if (!env.allowPrivateUrls) {
    if (url.protocol !== 'https:') throw badRequest('The URL must start with https://');
    await assertPublicHost(url.hostname);
  }
  if (/\{\{|\}\}/.test(template.replace(PLACEHOLDER, ''))) throw badRequest('Write details in the URL like {{order_number}}.');

  const twice = repeated(inputs.map((i) => i.name));
  if (twice) throw badRequest(`The detail "${twice}" is listed twice.`);
  for (const name of placeholdersIn(template)) {
    const input = inputs.find((i) => i.name === name);
    if (!input) throw badRequest(`The URL uses {{${name}}}, but there is no detail with that name.`);
    if (!input.required) throw badRequest(`"${name}" is part of the URL, so it has to be required.`);
  }

  const headerNames = headers.map((h) => h.name.toLowerCase());
  const blocked = headerNames.find((name) => BLOCKED_HEADERS.has(name));
  if (blocked) throw badRequest(`The header "${blocked}" is set automatically.`);
  const doubled = repeated(headerNames);
  if (doubled) throw badRequest(`The header "${doubled}" is listed twice.`);
  return url.origin;
}

/**
 * Turns submitted headers into encrypted ones. An empty value keeps the saved secret, but only while the
 * action still calls the same website: otherwise someone could point it at their own server and read the secret.
 */
function sealHeaders(headers, origin, saved) {
  const sameSite = saved && new URL(saved.url.replace(PLACEHOLDER, 'x')).origin === origin;
  return headers.map(({ name, value }) => {
    if (value) return { name, value: encryptSecret(value) };
    const old = saved?.headers.find((h) => h.name.toLowerCase() === name.toLowerCase());
    if (old && sameSite) return { name, value: old.value };
    throw badRequest(old ? `The website in the URL changed, so enter the value for "${name}" again.` : `Enter a value for the header "${name}".`);
  });
}

function masked(value) {
  try {
    return maskSecret(decryptSecret(value));
  } catch {
    return 'Unreadable, enter it again';
  }
}

const serializeAction = (a, stats) => ({
  id: String(a._id),
  name: a.name,
  description: a.description,
  method: a.method,
  url: a.url,
  headers: a.headers.map((h) => ({ name: h.name, masked: masked(h.value) })),
  inputs: a.inputs.map(({ name, type, description, required }) => ({ name, type, description: description || '', required })),
  responseFields: [...a.responseFields],
  requireConfirmation: a.requireConfirmation,
  enabled: a.enabled,
  stats: { runs: stats?.runs || 0, problems: stats?.problems || 0, lastRunAt: stats?.lastRunAt || null },
});

async function listActions(bot) {
  const since = new Date(Date.now() - STATS_DAYS * 24 * 60 * 60_000);
  const [actions, stats] = await Promise.all([
    BotAction.find({ bot: bot._id }).sort({ createdAt: 1 }).lean(),
    Message.aggregate([
      { $match: { org: toObjectId(bot.org), createdAt: { $gte: since }, bot: bot._id, 'actions.0': { $exists: true } } },
      { $unwind: '$actions' },
      { $match: { 'actions.state': { $ne: 'asked' } } },
      {
        $group: {
          _id: '$actions.actionId',
          runs: { $sum: 1 },
          problems: { $sum: { $cond: [{ $eq: ['$actions.state', 'ok'] }, 0, 1] } },
          lastRunAt: { $max: '$createdAt' },
        },
      },
    ]),
  ]);
  const byId = new Map(stats.map((s) => [String(s._id), s]));
  return { actions: actions.map((a) => serializeAction(a, byId.get(String(a._id)))), statsDays: STATS_DAYS, maxActions: MAX_ACTIONS };
}

async function findAction(req) {
  const { actionId } = req.params;
  const action = mongoose.isValidObjectId(actionId) && (await BotAction.findOne({ _id: actionId, bot: req.bot._id }));
  if (!action) throw notFound('Action not found.');
  return action;
}

async function assertRoomFor(bot, count) {
  if ((await BotAction.countDocuments({ bot: bot._id })) + count > MAX_ACTIONS) throw badRequest(`A bot can have up to ${MAX_ACTIONS} actions.`);
}

router.use(async (req, _res, next) => {
  req.bot = await findOrgBot(req.params.botId, req.user.org);
  next();
});

router.get('/', async (req, res) => {
  res.json(await listActions(req.bot));
});

router.post('/', canManage, validateBody(actionFields), async (req, res) => {
  await assertRoomFor(req.bot, 1);
  const origin = await checkDefinition(req.body);
  await BotAction.create({ ...req.body, headers: sealHeaders(req.body.headers, origin, null), org: req.user.org, bot: req.bot._id });
  res.status(201).json(await listActions(req.bot));
});

// Two ready-made actions that call the demo shop in demoStore.routes.js.
router.post('/examples', canManage, async (req, res) => {
  const orders = `${env.publicServerUrl}/api/demo-store/orders/{{order_number}}`;
  const inputs = [
    { name: 'order_number', type: 'text', description: 'The order number, for example 1042', required: true },
    { name: 'email', type: 'email', description: 'The email address used for the order', required: true },
  ];
  const examples = [
    {
      name: 'Check order status',
      description: 'Use when the customer asks where their order is, when it will arrive, or what its status is.',
      method: 'GET',
      url: orders,
      responseFields: ['order', 'status', 'items', 'carrier', 'expectedDelivery', 'deliveredOn'],
      requireConfirmation: false,
    },
    {
      name: 'Cancel order',
      description: 'Use when the customer clearly wants to cancel an order. Only orders that have not shipped can be cancelled.',
      method: 'POST',
      url: `${orders}/cancel`,
      responseFields: ['order', 'status', 'refund'],
      requireConfirmation: true,
    },
  ];
  const existing = new Set((await BotAction.find({ bot: req.bot._id }).select('url').lean()).map((a) => a.url));
  const missing = examples.filter((e) => !existing.has(e.url));
  if (!missing.length) throw badRequest('The demo actions are already added.');
  await assertRoomFor(req.bot, missing.length);
  await BotAction.insertMany(missing.map((e) => ({ ...e, inputs, headers: [], org: req.user.org, bot: req.bot._id })));
  res.status(201).json(await listActions(req.bot));
});

// Sends one real request with sample values, for an action that may not be saved yet.
router.post(
  '/test',
  canManage,
  aiAssistLimiter,
  validateBody(actionFields.extend({ id: z.string().max(64).optional(), values: z.record(z.string(), z.unknown()).default({}) })),
  async (req, res) => {
    const { id, values: sample, ...definition } = req.body;
    const origin = await checkDefinition(definition);
    const saved = id && mongoose.isValidObjectId(id) ? await BotAction.findOne({ _id: id, bot: req.bot._id }).lean() : null;
    const { values, problems } = readInputs(definition.inputs, sample);
    if (problems.length) throw badRequest(problems.join(' '));
    const run = await runAction({ ...definition, headers: sealHeaders(definition.headers, origin, saved) }, values);
    res.json({ state: run.state, httpStatus: run.httpStatus ?? null, durationMs: run.durationMs, error: run.error || null, result: run.result, raw: run.raw ?? null });
  },
);

router.patch('/:actionId', canManage, validateBody(actionFields.partial()), async (req, res) => {
  const action = await findAction(req);
  // Turning an action on or off must always work, even if its address can't be reached right now.
  if (Object.keys(req.body).every((key) => key === 'enabled')) {
    if (req.body.enabled !== undefined) action.enabled = req.body.enabled;
  } else {
    const next = { ...serializeAction(action), headers: action.headers.map((h) => ({ name: h.name, value: '' })), ...req.body };
    const origin = await checkDefinition(next);
    const headers = sealHeaders(next.headers, origin, action);
    for (const key of Object.keys(actionFields.shape)) action[key] = key === 'headers' ? headers : next[key];
  }
  await action.save();
  res.json(await listActions(req.bot));
});

router.delete('/:actionId', canManage, async (req, res) => {
  const action = await findAction(req);
  await action.deleteOne();
  res.json(await listActions(req.bot));
});

export default router;
