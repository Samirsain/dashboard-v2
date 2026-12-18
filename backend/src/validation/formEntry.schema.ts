import { z } from "zod";

/** Field label -> value. Which labels exist/are required depends on the form, so the service checks that. */
export const formEntrySchema = z.object({
  data: z.record(z.string(), z.string().trim().max(1000)),
});

export type FormEntryInput = z.infer<typeof formEntrySchema>;
