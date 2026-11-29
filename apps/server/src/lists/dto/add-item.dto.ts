import { createZodDto } from 'nestjs-zod';
import { AddItemSchema, AddListItemSchema } from '@grocerun/dto';

export class AddItemDto extends createZodDto(AddItemSchema) {}
export class AddListItemDto extends createZodDto(AddListItemSchema) {}
