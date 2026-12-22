import { z } from "zod";

export const orderInputSchema = z.object({
  productCode: z.string().min(1).max(80),
  recipientMsisdn: z.string().regex(/^(?:\+233|0)\d{9}$/, "Enter a valid Ghanaian phone number").optional(),
  afaDetails: z.object({
    fullName: z.string().trim().min(2).max(120),
    ghanaCardNumber: z.string().trim().min(5).max(40),
    dateOfBirth: z.string().date(),
    region: z.string().trim().min(2).max(80),
  }).optional(),
  acceptNonRefundable: z.literal(true),
});

export const apiOrderInputSchema = orderInputSchema.extend({
  recipientMsisdn: z.string().regex(/^(?:\+233|0)\d{9}$/),
});
