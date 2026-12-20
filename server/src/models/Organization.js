import mongoose from 'mongoose';
import { PROVIDERS } from '../services/ai/registry.js';

const { Schema } = mongoose;

// One entry per provider the workspace has configured. apiKey is AES-256-GCM encrypted.
const providerCredentialSchema = new Schema(
  {
    apiKey: { type: String, default: '' },
    baseUrl: { type: String, default: '' },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const organizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    plan: { type: String, enum: ['free', 'pro'], default: 'free' },
    providers: { type: Map, of: providerCredentialSchema, default: () => new Map() },
    aiSettings: {
      chat: {
        provider: { type: String, default: 'gemini' },
        model: { type: String, default: PROVIDERS.gemini.defaults.chatModel, trim: true },
        temperature: { type: Number, default: null, min: 0, max: 2 },
        maxTokens: { type: Number, default: null, min: 1, max: 64_000 },
      },
      embedding: {
        provider: { type: String, default: 'gemini' },
        model: { type: String, default: PROVIDERS.gemini.defaults.embeddingModel, trim: true },
        dimensions: { type: Number, default: PROVIDERS.gemini.defaults.dimensions, min: 64, max: 8192 },
      },
    },
  },
  { timestamps: true },
);

export const Organization = mongoose.model('Organization', organizationSchema);
