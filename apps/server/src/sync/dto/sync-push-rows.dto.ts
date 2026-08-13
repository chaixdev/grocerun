import { z } from 'zod';

const SyncPushRowSchema = z.object({
  newDocumentState: z.record(z.string(), z.unknown()),
  // Validate that assumedMasterState, when present and non-null, has a
  // well-formed updatedAt ISO-8601 string. Other fields are passed through
  // (only updatedAt is read for the concurrency check). A malformed
  // updatedAt is rejected with 400 here rather than silently misclassified
  // as CONCURRENT_EDIT downstream.
  assumedMasterState: z
    .object({ updatedAt: z.string().datetime().optional() })
    .passthrough()
    .nullable()
    .optional(),
});

/**
 * Schema for the raw POST /sync/:collection/push body — an array of push rows.
 * Applied directly via @Body(new ZodValidationPipe(SyncPushRowsSchema))
 * because the body is a top-level array, not an object (createZodDto requires
 * an object shape).
 */
export const SyncPushRowsSchema = z.array(SyncPushRowSchema);
