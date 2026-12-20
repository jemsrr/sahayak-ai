import mongoose from 'mongoose';

const { Schema } = mongoose;

const conversationSchema = new Schema(
  {
    org: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    bot: { type: Schema.Types.ObjectId, ref: 'Bot', required: true, index: true },
    visitorId: { type: String, required: true, index: true },
    visitorName: { type: String, trim: true, maxlength: 80 },
    visitorEmail: { type: String, trim: true, lowercase: true, maxlength: 120 },

    // ai = the bot answers · human = an agent has taken over · resolved = closed
    status: { type: String, enum: ['ai', 'human', 'resolved'], default: 'ai', index: true },
    // The widget authenticates with a random token; only its hash is stored.
    tokenHash: { type: String, required: true, select: false },

    handoffReason: String,
    handedOffAt: Date,
    resolvedAt: Date,
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User' }, // the teammate who handles it; empty = nobody yet
    // How long customers wait for a person: from the first time the AI or the visitor asked, to the first reply.
    humanRequestedAt: Date,
    firstAgentReplyAt: Date,

    lastMessageAt: { type: Date, default: Date.now },
    lastMessagePreview: String,
    messageCount: { type: Number, default: 0 },
    unreadCount: { type: Number, default: 0 }, // visitor messages an agent hasn't opened yet

    // An action the AI wants to run, waiting for the visitor to press Confirm (services/actions).
    pendingAction: {
      type: new Schema(
        {
          id: String, // one-time id: pressing Confirm twice runs the action once
          actionId: Schema.Types.ObjectId,
          name: String,
          values: Schema.Types.Mixed,
          details: [new Schema({ label: String, value: String }, { _id: false })],
          createdAt: Date,
        },
        { _id: false },
      ),
      default: undefined,
    },

    isPreview: { type: Boolean, default: false }, // started from the dashboard preview (excluded from analytics)
    meta: {
      pageUrl: String,
      userAgent: String,
    },

    // AI summary for agents — generated on handoff or on demand (services/assist/insights.js)
    insights: {
      summary: String,
      sentiment: { type: String, enum: ['positive', 'neutral', 'negative', 'frustrated'] },
      topic: String,
      nextStep: String,
      generatedAt: Date,
      messageCount: Number, // conversation.messageCount when generated → "new messages since"
    },
  },
  { timestamps: true },
);

conversationSchema.index({ org: 1, lastMessageAt: -1 });
conversationSchema.index({ org: 1, createdAt: -1 });

export const Conversation = mongoose.model('Conversation', conversationSchema);
