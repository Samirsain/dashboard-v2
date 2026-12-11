import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD");

export const holidaySchema = z.object({
  date: isoDate,
  name: z.string().trim().min(1, "Give the holiday a name").max(100),
});

export const holidayParamSchema = z.object({ date: isoDate });

export const createLeaveSchema = z.object({
  fromDate: isoDate,
  toDate: isoDate,
  type: z.enum(["Full Day", "Half Day"]).default("Full Day"),
  reason: z.string().trim().min(1, "Reason is required").max(500),
});

export const decideLeaveSchema = z.object({
  status: z.enum(["Approved", "Rejected"]),
  note: z.string().trim().max(500).default(""),
});

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

export const pushEndpointSchema = z.object({ endpoint: z.string().url() });

export type HolidayInput = z.infer<typeof holidaySchema>;
export type CreateLeaveInput = z.infer<typeof createLeaveSchema>;
export type DecideLeaveInput = z.infer<typeof decideLeaveSchema>;
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;
