import mongoose from 'mongoose';

const { Schema } = mongoose;

const sourceRefSchema = new Schema(
  {
    sourceId: Schema.Types.ObjectId,
    title: String,
    url: String,
    score: Number,
  },
  { _id: false },
);

// What the AI did (or asked to do) through the business's own API while writing this reply. Dashboard only.
const actionRunSchema = new Schema(
  {
    actionId: Schema.Types.ObjectId,
    name: String,
    method: String,
    // asked = waiting for the visitor's Confirm · unknown = sent, but no usable answer came back
    state: { type: String, enum: ['asked', 'ok', 'failed', 'unknown'] },
    confirmed: Boolean, // the visitor pressed Confirm
    inputs: { type: [new Schema({ label: String, value: String }, { _id: false })], default: undefined },
    result: String, // what the AI was told
    error: String,
    httpStatus: Number,
    durationMs: Number,
  },
  { _id: false },
);

const messageSchema = new Schema(
  {
    org: { type: Schema.Types.ObjectId, required: true },
    bot: { type: Schema.Types.ObjectId, required: true },
    conversation: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    // visitor = website visitor · ai = the bot · agent = a human teammate · system = status notes
    role: { type: String, enum: ['visitor', 'ai', 'agent', 'system'], required: true },
    content: { type: String, required: true, maxlength: 20_000 },
    sources: { type: [sourceRefSchema], default: undefined },
    actions: { type: [actionRunSchema], default: undefined },
    agent: {
      id: Schema.Types.ObjectId,
      name: String,
    },
    usage: {
      provider: String,
      model: String,
      inputTokens: Number,
      outputTokens: Number,
      latencyMs: Number,
    },
    feedback: { type: String, enum: ['up', 'down', null], default: null },
    isGreeting: { type: Boolean, default: undefined }, // the bot's canned welcome message — not rateable
    isError: { type: Boolean, default: undefined },
    errorDetail: { type: String, default: undefined }, // dashboard-only diagnostic
    gapReviewedAt: { type: Date, default: undefined }, // visitor question already handled in Knowledge gaps (answered or dismissed)
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

messageSchema.index({ org: 1, createdAt: -1 });
messageSchema.index({ conversation: 1, createdAt: 1 });

export const Message = mongoose.model('Message', messageSchema);
