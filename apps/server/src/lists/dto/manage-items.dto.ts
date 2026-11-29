import { createZodDto } from 'nestjs-zod';
import { ToggleItemSchema, UpdateQuantitySchema } from '@grocerun/dto';

export class ToggleItemDto extends createZodDto(ToggleItemSchema) {}
export class UpdateQuantityDto extends createZodDto(UpdateQuantitySchema) {}
