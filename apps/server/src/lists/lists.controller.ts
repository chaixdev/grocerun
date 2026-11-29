import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { ListsService } from './lists.service';
import { AuthGuard, JwtPayload } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { CreateListDto } from './dto/create-list.dto';
import { AddItemDto, AddListItemDto } from './dto/add-item.dto';
import { ToggleItemDto, UpdateListItemDto, UpdateQuantityDto } from './dto/manage-items.dto';

@Controller('lists')
@UseGuards(AuthGuard)
export class ListsController {
  constructor(private readonly listsService: ListsService) {}

  @Post()
  async createList(
    @Body() dto: CreateListDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.listsService.createList(dto, user.userId!);
  }

  @Get('store/:storeId')
  async getLists(
    @Param('storeId') storeId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.listsService.getLists(storeId, user.userId!);
  }

  @Get('store/:storeId/active')
  async getActiveListForStore(
    @Param('storeId') storeId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.listsService.getActiveListForStore(storeId, user.userId!);
  }

  @Get(':listId')
  async getList(
    @Param('listId') listId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.listsService.getList(listId, user.userId!);
  }

  /**
   * RESTful add: list identity comes from the path.
   */
  @Post(':listId/items')
  async addItemToNestedList(
    @Param('listId') listId: string,
    @Body() dto: AddListItemDto,
    @CurrentUser() user: JwtPayload,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.listsService.addItemToList(
      { ...dto, listId },
      user.userId!,
      idempotencyKey,
    );
    res.status(result.statusCode);
    return result.body;
  }

  /**
   * Legacy add route retained for older clients; supports the same idempotency
   * and client-generated IDs.
   */
  @Post('items/add')
  async addItemToList(
    @Body() dto: AddItemDto,
    @CurrentUser() user: JwtPayload,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.listsService.addItemToList(
      dto,
      user.userId!,
      idempotencyKey,
    );
    res.status(result.statusCode);
    return result.body;
  }

  @Patch('items/toggle')
  async toggleListItem(
    @Body() dto: ToggleItemDto,
    @CurrentUser() user: JwtPayload,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.listsService.toggleListItem(
      dto,
      user.userId!,
      idempotencyKey,
    );
    res.status(result.statusCode);
    return result.body;
  }

  @Patch('items/quantity')
  async updateListItemQuantity(
    @Body() dto: UpdateQuantityDto,
    @CurrentUser() user: JwtPayload,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.listsService.updateListItemQuantity(
      dto,
      user.userId!,
      idempotencyKey,
    );
    res.status(result.statusCode);
    return result.body;
  }

  /**
   * RESTful list-item update (toggle + quantity/unit in one command).
   */
  @Patch(':listId/items/:itemId')
  async updateListItem(
    @Param('listId') listId: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateListItemDto,
    @CurrentUser() user: JwtPayload,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.listsService.updateListItem(
      listId,
      itemId,
      dto,
      user.userId!,
      idempotencyKey,
    );
    res.status(result.statusCode);
    return result.body;
  }

  @Delete('items/:listItemId')
  async removeItemFromList(
    @Param('listItemId') listItemId: string,
    @CurrentUser() user: JwtPayload,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.listsService.removeItemFromList(
      listItemId,
      user.userId!,
      idempotencyKey,
    );
    res.status(result.statusCode);
    return result.body;
  }

  /**
   * RESTful list-item delete; idempotent when already soft-deleted.
   */
  @Delete(':listId/items/:itemId')
  async removeItemFromNestedList(
    @Param('listId') listId: string,
    @Param('itemId') itemId: string,
    @CurrentUser() user: JwtPayload,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.listsService.removeItemFromList(
      itemId,
      user.userId!,
      idempotencyKey,
      listId,
    );
    res.status(result.statusCode);
    return result.body;
  }

  @Post(':listId/complete')
  async completeList(
    @Param('listId') listId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.listsService.completeList(listId, user.userId!);
  }

  @Post(':listId/start-shopping')
  async startShopping(
    @Param('listId') listId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.listsService.startShopping(listId, user.userId!);
  }

  @Post(':listId/cancel-shopping')
  async cancelShopping(
    @Param('listId') listId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.listsService.cancelShopping(listId, user.userId!);
  }
}
