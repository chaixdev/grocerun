import { createZodDto } from 'nestjs-zod';
import { SyncPullParamsSchema } from '@grocerun/dto';

export class SyncPullParamsDto extends createZodDto(SyncPullParamsSchema) {}
