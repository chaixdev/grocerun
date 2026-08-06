import { z } from 'zod';

const SyncPushRowSchema = z.object({
  newDocumentState: z.record(z.string(), z.unknown()),
  assumedMasterState: z.record(z.string(), z.unknown()).nullable().optional(),
});

/**
 * Schema for the raw POST /sync/:collection/push body — an array of push rows.
 * Applied directly via @Body(new ZodValidationPipe(SyncPushRowsSchema))
 * because the body is a top-level array, not an object (createZodDto requires
 * an object shape).
 */
export const SyncPushRowsSchema = z.array(SyncPushRowSchema);
