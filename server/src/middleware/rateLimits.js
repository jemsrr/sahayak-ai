import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

const common = { standardHeaders: 'draft-8', legacyHeaders: false };

export const authLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60_000,
  limit: 30,
  message: { error: 'Too many login attempts. Please try again in a few minutes.' },
});

export const apiLimiter = rateLimit({
  ...common,
  windowMs: 60_000,
  limit: 600,
  message: { error: 'Too many requests. Please slow down.' },
});

export const widgetCreateLimiter = rateLimit({
  ...common,
  windowMs: 10 * 60_000,
  limit: 20,
  message: { error: 'Too many new chats from this device. Please wait a few minutes.' },
});

export const widgetMessageLimiter = rateLimit({
  ...common,
  windowMs: 60_000,
  limit: 20,
  message: { error: 'You are sending messages too quickly. Please wait a moment.' },
});

// AI-assist features (copilot, summaries, gap analysis…) call the workspace's AI provider on demand.
// Counted per signed-in user so one busy teammate can't burn the whole free-tier quota.
export const aiAssistLimiter = rateLimit({
  ...common,
  windowMs: 60_000,
  limit: 20,
  keyGenerator: (req) => (req.user ? `user:${req.user.id}` : ipKeyGenerator(req.ip)),
  message: { error: 'Too many AI requests. Please wait a minute and try again.' },
});
