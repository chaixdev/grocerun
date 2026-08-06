import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

const SyncPushRowSchema = z.object({
  newDocumentState: z.record(z.string(), z.unknown()),
  assumedMasterState: z.record(z.string(), z.unknown()).nullable().optional(),
});

export class SyncPushRowsDto extends createZodDto(z.object({
  rows: z.array(SyncPushRowSchema),
})) {}
