import mongoose from 'mongoose';

const { Schema } = mongoose;

// A piece of a knowledge source plus its embedding vector (L2-normalised).
const chunkSchema = new Schema(
  {
    org: { type: Schema.Types.ObjectId, required: true },
    bot: { type: Schema.Types.ObjectId, required: true },
    source: { type: Schema.Types.ObjectId, ref: 'KnowledgeSource', required: true, index: true },
    position: Number,
    text: { type: String, required: true },
    embedding: { type: [Number], required: true },
    embeddingSignature: { type: String, required: true },
  },
  { versionKey: false },
);

chunkSchema.index({ bot: 1, embeddingSignature: 1 });

export const Chunk = mongoose.model('Chunk', chunkSchema);
