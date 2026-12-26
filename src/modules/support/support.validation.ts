import { z } from 'zod';

export const contactSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  orderNumber: z.string().trim().max(80).optional().default(''),
  subject: z.string().trim().min(2).max(100),
  message: z.string().trim().min(10).max(2000),
}).strict();

export type ContactInput = z.infer<typeof contactSchema>;
