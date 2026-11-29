import { Injectable, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { AccessService } from '../shared/access.service';
import { SseBroadcastService } from '../sync/sse-broadcast.service';
import { SseSyncBroadcastService } from '../shared/sse-sync-broadcast.service';
import { CreateHouseholdDto, UpdateHouseholdDto } from './dto/household.dto';
import { cascadeSoftDeleteHousehold } from '../shared/cascade-soft-delete';
import { SYNC_CHANGE } from '../shared/sync-change';

/**
 * Read view used by the settings screens: household identity plus its active
 * members and active invitations.
 */
const householdViewInclude = {
  users: {
    select: { id: true, name: true, email: true, image: true },
  },
  invitations: {
    where: { status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      token: true,
      status: true,
      expiresAt: true,
      createdAt: true,
      creatorId: true,
    },
  },
} satisfies Prisma.HouseholdInclude;

type HouseholdViewRow = Prisma.HouseholdGetPayload<{
  include: typeof householdViewInclude;
}>;

@Injectable()
export class HouseholdsService {
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private sseBroadcast: SseBroadcastService,
    private sseSyncBroadcast: SseSyncBroadcastService,
  ) {}

  private toHouseholdView(household: HouseholdViewRow) {
    return {
      id: household.id,
      name: household.name,
      ownerId: household.ownerId,
      createdAt: household.createdAt,
      updatedAt: household.updatedAt,
      _count: { users: household.users.length },
      members: household.users.map((user) => ({
        userId: user.id,
        name: user.name ?? '',
        email: user.email ?? '',
        image: user.image ?? '',
      })),
      invitations: household.invitations.map((invitation) => ({
        id: invitation.id,
        token: invitation.token,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
        createdAt: invitation.createdAt,
        creatorId: invitation.creatorId,
      })),
    };
  }

  async getHouseholds(userId: string) {
    const households = await this.prisma.household.findMany({
      where: {
        deleted: false,
        users: { some: { id: userId } },
      },
      orderBy: { createdAt: 'desc' },
      include: householdViewInclude,
    });

    return households.map((household) => this.toHouseholdView(household));
  }

  async getHousehold(householdId: string, userId: string) {
    await this.access.verifyHouseholdAccess(householdId, userId);

    const household = await this.prisma.household.findFirst({
      where: { id: householdId, deleted: false },
      include: householdViewInclude,
    });

    if (!household) {
      throw new NotFoundException('Household not found');
    }

    return this.toHouseholdView(household);
  }

  /**
   * Active catalog items across every store in the household, sorted by name.
   * Used to prefetch the offline catalog without a per-store round-trip.
   */
  async getHouseholdItems(householdId: string, userId: string) {
    await this.access.verifyHouseholdAccess(householdId, userId);

    return this.prisma.item.findMany({
      where: {
        deleted: false,
        store: { householdId, deleted: false },
      },
      orderBy: { name: 'asc' },
      take: 2000,
      select: {
        id: true,
        name: true,
        storeId: true,
        sectionId: true,
        defaultUnit: true,
        note: true,
        purchaseCount: true,
        lastPurchased: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async createHousehold(dto: CreateHouseholdDto, userId: string) {
    const household = await this.prisma.household.create({
      data: {
        name: dto.name,
        ownerId: userId,
        users: { connect: { id: userId } },
      },
    });

    this.sseSyncBroadcast.byHousehold(household.id, SYNC_CHANGE.household, 'household-mutation');

    return household;
  }

  async renameHousehold(householdId: string, dto: UpdateHouseholdDto, userId: string) {
    const household = await this.prisma.household.findFirst({
      where: { id: householdId, deleted: false },
      select: { ownerId: true },
    });

    if (!household) {
      throw new NotFoundException('Household not found');
    }

    // Only owner can rename
    if (household.ownerId !== userId) {
      throw new ForbiddenException('Only the owner can rename the household');
    }

    await this.prisma.household.update({
      where: { id: householdId, deleted: false },
      data: {
        name: dto.name,
      },
    });

    this.sseSyncBroadcast.byHousehold(householdId, SYNC_CHANGE.household, 'household-mutation');

    return { success: true };
  }

  async leaveHousehold(householdId: string, userId: string) {
    const household = await this.prisma.household.findFirst({
      where: { id: householdId, deleted: false },
      select: { ownerId: true },
    });

    if (!household) {
      throw new NotFoundException('Household not found');
    }

    if (household.ownerId === userId) {
      throw new BadRequestException('Owners cannot leave their own household. Delete it instead.');
    }

    await this.prisma.household.update({
      where: { id: householdId, deleted: false },
      data: {
        updatedAt: new Date(),
        users: { disconnect: { id: userId } },
      },
    });

    this.sseBroadcast.notifyHouseholdRemoved([userId], householdId);

    this.sseSyncBroadcast.byHousehold(householdId, SYNC_CHANGE.household, 'household-mutation');

    return { success: true };
  }

  async deleteHousehold(householdId: string, userId: string) {
    const household = await this.prisma.household.findFirst({
      where: { id: householdId, deleted: false },
      include: { _count: { select: { users: true } } },
    });

    if (!household) {
      throw new NotFoundException('Household not found');
    }

    // Verify ownership — only the owner can delete
    if (household.ownerId !== userId) {
      throw new ForbiddenException('Only the owner can delete the household');
    }

    // Verify member count
    if (household._count.users > 1) {
      throw new BadRequestException('Cannot delete household with other members. Remove them first.');
    }

    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await cascadeSoftDeleteHousehold(tx, householdId, now);
    });

    this.sseBroadcast.notifyHouseholdRemoved([userId], householdId);

    this.sseSyncBroadcast.byHousehold(householdId, SYNC_CHANGE.householdCascade, 'household-mutation');

    return { success: true };
  }

  async removeMember(householdId: string, memberUserId: string, requestingUserId: string) {
    const household = await this.prisma.household.findFirst({
      where: { id: householdId, deleted: false },
      select: { ownerId: true },
    });

    if (!household) {
      throw new NotFoundException('Household not found');
    }

    // Only owner can remove members
    if (household.ownerId !== requestingUserId) {
      throw new ForbiddenException('Only the owner can remove members');
    }

    // Cannot remove yourself — use leave flow instead
    if (memberUserId === requestingUserId) {
      throw new BadRequestException('Cannot remove yourself. Use the leave flow instead.');
    }

    // Cannot remove the owner
    if (memberUserId === household.ownerId) {
      throw new BadRequestException('Cannot remove the owner. Transfer ownership first.');
    }

    await this.prisma.household.update({
      where: { id: householdId, deleted: false },
      data: {
        updatedAt: new Date(),
        users: { disconnect: { id: memberUserId } },
      },
    });

    // Notify the removed user so they can clean up their local state
    this.sseBroadcast.notifyHouseholdRemoved([memberUserId], householdId);

    this.sseSyncBroadcast.byHousehold(householdId, SYNC_CHANGE.household, 'household-mutation');

    return { success: true };
  }
}
