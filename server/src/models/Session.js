import mongoose from 'mongoose';

const { Schema } = mongoose;

// One signed-in browser (services/sessions.js). Deleting the session signs that browser out.
const sessionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    renewals: { type: Number, default: 0 }, // which version of the cookie is the current one
    renewedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // MongoDB deletes expired sessions

export const Session = mongoose.model('Session', sessionSchema);
