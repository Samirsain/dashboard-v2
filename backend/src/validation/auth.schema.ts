import { z } from "zod";

export const loginSchema = z.object({
  // Accepts either an Email or an Employee Code (e.g. "EM01").
  identifier: z.string().min(1, "identifier (email or employee code) is required"),
  password: z.string().min(1, "Password is required"),
});

export type LoginInput = z.infer<typeof loginSchema>;
