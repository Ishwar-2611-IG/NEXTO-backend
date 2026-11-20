import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/asyncHandler.js';
import { validate } from '../../middleware/validate.js';
import { SupportTicket } from './supportTicket.model.js';
const router = Router();
const contactSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  orderNumber: z.string().trim().max(80).optional().default(''),
  subject: z.string().trim().min(2).max(100),
  message: z.string().trim().min(10).max(2000),
}).strict();
router.post('/contact', validate({ body: contactSchema }), asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.create(req.body);
  res.status(201).json({ success: true, message: 'Support request received', data: { ticket: { id: ticket._id.toString(), status: ticket.status, createdAt: ticket.createdAt } } });
}));
export default router;
