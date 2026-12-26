import { asyncHandler } from '../../common/asyncHandler.js';
import { createSupportTicket } from './support.service.js';

export const createSupportTicketController = asyncHandler(async (req, res) => {
  const ticket = await createSupportTicket(req.body);
  res.status(201).json({ success: true, message: 'Support request received', data: { ticket } });
});
