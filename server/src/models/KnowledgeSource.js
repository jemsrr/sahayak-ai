import mongoose from 'mongoose';

const { Schema } = mongoose;

const knowledgeSourceSchema = new Schema(
  {
    org: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    bot: { type: Schema.Types.ObjectId, ref: 'Bot', required: true, index: true },
    type: { type: String, enum: ['file', 'url', 'text'], required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    url: String,
    fileName: String,
    mimeType: String,
    size: Number,
    // Extracted plain text, kept so we can re-index (e.g. after switching embedding model) without re-uploading.
    rawText: { type: String, select: false },
    charCount: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'processing', 'ready', 'failed'], default: 'pending', index: true },
    error: String,
    chunkCount: { type: Number, default: 0 },
    embeddingSignature: String,
    processedAt: Date,
  },
  { timestamps: true },
);

export const KnowledgeSource = mongoose.model('KnowledgeSource', knowledgeSourceSchema);
