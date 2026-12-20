import mongoose from 'mongoose';

const { Schema } = mongoose;

// An open invite to a workspace. The link's token is computed from _id (utils/signedToken.js), so it isn't stored.
const inviteSchema = new Schema(
  {
    org: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    role: { type: String, enum: ['admin', 'agent'], required: true },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

inviteSchema.index({ org: 1, email: 1 }, { unique: true }); // one open invite per person
inviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // MongoDB deletes expired invites

export const Invite = mongoose.model('Invite', inviteSchema);
