import { Schema, model, type InferSchemaType } from 'mongoose';
const supportTicketSchema = new Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  orderNumber: { type: String, trim: true, maxlength: 80, default: '' },
  subject: { type: String, required: true, trim: true, maxlength: 100 },
  message: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
  status: { type: String, enum: ['open', 'in_progress', 'resolved'], default: 'open', index: true },
}, { timestamps: true, versionKey: false });
supportTicketSchema.index({ createdAt: -1 });
export type SupportTicketData = InferSchemaType<typeof supportTicketSchema>;
export const SupportTicket = model('SupportTicket', supportTicketSchema);
