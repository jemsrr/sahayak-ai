import mongoose from 'mongoose';

const { Schema } = mongoose;

export const ACTION_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
export const INPUT_TYPES = ['text', 'email', 'number', 'boolean'];

// Something the bot can do through the business's own API, such as "Check order status".
// The chat model sees each enabled action as a tool (services/actions).
const botActionSchema = new Schema(
  {
    org: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    bot: { type: Schema.Types.ObjectId, ref: 'Bot', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, required: true, trim: true, maxlength: 500 }, // tells the AI when to use it
    method: { type: String, enum: ACTION_METHODS, default: 'GET' },
    url: { type: String, required: true, maxlength: 1000 }, // may contain {{input_name}} placeholders
    headers: { type: [new Schema({ name: String, value: String }, { _id: false })], default: [] }, // values are encrypted
    inputs: {
      type: [
        new Schema(
          {
            name: { type: String, required: true },
            type: { type: String, enum: INPUT_TYPES, default: 'text' },
            description: String,
            required: { type: Boolean, default: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    responseFields: { type: [String], default: [] }, // dot paths the AI may see; empty = the whole response
    requireConfirmation: { type: Boolean, default: false }, // the visitor must press a button first
    enabled: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const BotAction = mongoose.model('BotAction', botActionSchema);
