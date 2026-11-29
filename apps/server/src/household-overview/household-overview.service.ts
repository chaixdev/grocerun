import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

@Injectable()
export class HouseholdOverviewService {
  constructor(private prisma: PrismaService) {}

  async getHouseholdOverview(userId: string) {
    // Fetch households where the user is a member
    // Include stores and their ACTIVE lists (status != 'COMPLETED')
    const households = await this.prisma.household.findMany({
      where: {
        deleted: false,
        users: {
          some: {
            id: userId
          }
        }
      },
      include: {
        stores: {
          where: { deleted: false },
          include: {
            lists: {
              where: {
                deleted: false,
                status: { not: 'COMPLETED' }
              },
              orderBy: { updatedAt: 'desc' },
              include: {
                _count: {
                  // Soft-deleted rows stay in the table, but must not inflate the badge.
                  select: { items: { where: { deleted: false } } }
                }
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    return households;
  }
}
