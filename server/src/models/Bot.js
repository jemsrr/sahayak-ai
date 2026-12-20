import mongoose from 'mongoose';

const { Schema } = mongoose;

// A question customers asked that the bot couldn't answer (services/assist/gaps.js).
const gapSchema = new Schema({
  topic: String,
  question: { type: String, required: true },
  examples: { type: [String], default: [] },
  count: { type: Number, default: 1 },
  draftAnswer: String, // proposed from a human agent's reply, if there was one
  status: { type: String, enum: ['open', 'answered', 'dismissed'], default: 'open' },
  sourceId: Schema.Types.ObjectId, // knowledge source created when the team answered it
  messageIds: { type: [Schema.Types.ObjectId], default: undefined }, // the visitor questions behind this gap
});

const botSchema = new Schema(
  {
    org: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    isActive: { type: Boolean, default: true },

    // Behaviour
    welcomeMessage: { type: String, default: 'Hi there! 👋 How can I help you today?', maxlength: 500 },
    instructions: { type: String, default: '', maxlength: 4000 },
    tone: { type: String, enum: ['friendly', 'professional', 'concise'], default: 'friendly' },
    suggestedQuestions: { type: [String], default: [] },
    fallbackMessage: {
      type: String,
      default: "Sorry, I couldn't find an answer to that. Could you rephrase it, or would you like to talk to our team?",
      maxlength: 500,
    },

    // Human handoff
    handoffEnabled: { type: Boolean, default: true },
    handoffMessage: {
      type: String,
      default: "I'm connecting you with a member of our team. They'll reply right here — please keep this window open.",
      maxlength: 500,
    },

    // Appearance & security
    brandColor: { type: String, default: '#4f46e5', match: /^#[0-9a-fA-F]{6}$/ },
    position: { type: String, enum: ['right', 'left'], default: 'right' },
    allowedDomains: { type: [String], default: [] },

    // Latest "knowledge gaps" analysis
    gapReport: {
      generatedAt: Date,
      days: Number,
      analyzedQuestions: Number,
      gaps: { type: [gapSchema], default: undefined },
    },
  },
  { timestamps: true },
);

export const Bot = mongoose.model('Bot', botSchema);
