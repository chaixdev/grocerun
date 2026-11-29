import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { ItemsService } from './items.service';
import { AuthGuard, JwtPayload } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UpdateItemDto } from './dto/update-item.dto';
import { SearchItemsDto, GetTopItemsDto } from './dto/query-items.dto';

@Controller('items')
@UseGuards(AuthGuard)
export class ItemsController {
  constructor(private readonly itemsService: ItemsService) {}

  @Patch(':id')
  async updateItem(
    @Param('id') itemId: string,
    @Body() dto: UpdateItemDto,
    @CurrentUser() user: JwtPayload,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.itemsService.updateItem(
      itemId,
      dto,
      user.userId!,
      idempotencyKey,
    );
    res.status(result.statusCode);
    return result.body;
  }

  @Get('search')
  async searchItems(
    @Query() dto: SearchItemsDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.itemsService.searchItems(dto, user.userId!);
  }

  @Get('top')
  async getTopItems(
    @CurrentUser() user: JwtPayload,
    @Query() dto: GetTopItemsDto,
  ) {
    return this.itemsService.getTopItems(dto, user.userId!);
  }

  @Get('store/:storeId')
  async getStoreItems(
    @Param('storeId') storeId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.itemsService.getStoreItems(storeId, user.userId!);
  }
}
