import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { createSupportTicketController } from './support.controller.js';
import { contactSchema } from './support.validation.js';

const router = Router();
router.post('/contact', validate({ body: contactSchema }), createSupportTicketController);

export default router;
