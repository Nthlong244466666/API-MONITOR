import { z } from 'zod';

// Only the display name can be changed without a separate identity verification flow.
export const profilePatchSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
  })
  .strict();
