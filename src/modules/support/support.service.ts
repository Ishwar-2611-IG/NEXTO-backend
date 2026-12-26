import { SupportTicket } from './supportTicket.model.js';
import type { ContactInput } from './support.validation.js';

export async function createSupportTicket(input: ContactInput) {
  const ticket = await SupportTicket.create(input);
  return { id: ticket._id.toString(), status: ticket.status, createdAt: ticket.createdAt };
}
