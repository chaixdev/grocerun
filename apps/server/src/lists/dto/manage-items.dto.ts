import { createZodDto } from 'nestjs-zod';
import {
  ToggleItemSchema,
  UpdateQuantitySchema,
  RemoveItemSchema,
  ListIdSchema,
  UpdateListItemSchema,
} from '@grocerun/dto';

export class ToggleItemDto extends createZodDto(ToggleItemSchema) {}
export class UpdateQuantityDto extends createZodDto(UpdateQuantitySchema) {}
export class RemoveItemDto extends createZodDto(RemoveItemSchema) {}
export class ListIdDto extends createZodDto(ListIdSchema) {}
export class UpdateListItemDto extends createZodDto(UpdateListItemSchema) {}
