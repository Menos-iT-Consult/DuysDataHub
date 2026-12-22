import { z } from "zod";

export const orderInputSchema = z.object({
  productCode: z.string().min(1).max(80),
  recipientMsisdn: z.string().regex(/^(?:\+233|0)\d{9}$/, "Enter a valid Ghanaian phone number").optional(),
  afaDetails: z.object({
    fullName: z.string().trim().min(2).max(120),
    ghanaCardNumber: z.string().trim().regex(/^GHA-\d{9}-\d$/, "Enter a valid Ghana Card number"),
    dateOfBirth: z.string().date(),
    location: z.string().trim().min(2).max(120),
    region: z.string().trim().min(2).max(80),
    occupation: z.string().trim().min(2).max(120),
  }).optional(),
  acceptNonRefundable: z.literal(true),
});

export const apiOrderInputSchema = orderInputSchema.extend({
  recipientMsisdn: z.string().regex(/^(?:\+233|0)\d{9}$/),
});

export const bulkOrderInputSchema = z.object({
  items: z.array(z.object({
    productCode: z.string().min(1).max(80),
    recipientMsisdn: z.string().regex(/^(?:\+233|0)\d{9}$/),
  })).min(1).max(100),
  acceptNonRefundable: z.literal(true),
});
