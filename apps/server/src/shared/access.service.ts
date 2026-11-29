import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';

@Injectable()
export class AccessService {
  constructor(private prisma: PrismaService) {}

  /**
   * Verify that a store exists (not deleted) and the user is a member
   * of its household. Throws NotFoundException or ForbiddenException.
   */
  async verifyStoreAccess(
    storeId: string,
    userId: string,
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<void> {
    const store = await tx.store.findFirst({
      where: { id: storeId, deleted: false },
      select: {
        household: {
          select: {
            users: {
              where: { id: userId },
              select: { id: true },
            },
          },
        },
      },
    });

    if (!store) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Store not found',
      });
    }

    if (store.household.users.length === 0) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'HOUSEHOLD_ACCESS_REVOKED',
        message: 'Access denied',
      });
    }
  }

  /**
   * Verify that a household exists (not deleted) and the user is a member.
   * Throws NotFoundException or ForbiddenException.
   */
  async verifyHouseholdAccess(
    householdId: string,
    userId: string,
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<void> {
    const household = await tx.household.findFirst({
      where: { id: householdId, deleted: false },
      select: {
        users: {
          where: { id: userId },
          select: { id: true },
        },
      },
    });

    if (!household) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Household not found',
      });
    }

    if (household.users.length === 0) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'HOUSEHOLD_ACCESS_REVOKED',
        message: 'Access denied',
      });
    }
  }
}
