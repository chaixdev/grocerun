import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';

/**
 * Normalised command result. Controllers use `statusCode` to reproduce the
 * original response status (e.g. 201 for a create, 200 for a merge) and return
 * `body` as the response payload.
 */
export interface CommandResult<T> {
  statusCode: number;
  body: T;
}

/**
 * Server-side command idempotency backed by the `ProcessedCommand` table.
 *
 * Only successful (2xx) responses are persisted. A handler that throws (4xx/5xx)
 * rolls the transaction back, so the key is never poisoned. Concurrent duplicate
 * delivery is handled by re-reading the committed row when the `(userId, key)`
 * primary key collides (`P2002`).
 */
@Injectable()
export class IdempotencyService {
  constructor(private prisma: PrismaService) {}

  async execute<T>(
    userId: string,
    key: string | undefined,
    handler: (tx: Prisma.TransactionClient) => Promise<CommandResult<T>>,
  ): Promise<CommandResult<T>> {
    if (!key) {
      return this.prisma.$transaction((tx) => handler(tx));
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.processedCommand.findUnique({
          where: { userId_key: { userId, key } },
        });

        if (existing) {
          return this.replay<T>(existing.statusCode, existing.responseJson);
        }

        const result = await handler(tx);

        if (result.statusCode >= 200 && result.statusCode < 300) {
          await tx.processedCommand.create({
            data: {
              userId,
              key,
              statusCode: result.statusCode,
              responseJson: JSON.stringify(result.body),
            },
          });
        }

        return result;
      });
    } catch (error) {
      // Two concurrent first-time retries can both miss the initial read and
      // race on the compound primary key. The winner's response is authoritative.
      if (this.isUniqueConstraintError(error)) {
        const committed = await this.prisma.processedCommand.findUnique({
          where: { userId_key: { userId, key } },
        });
        if (committed) {
          return this.replay<T>(committed.statusCode, committed.responseJson);
        }
      }

      throw error;
    }
  }

  private replay<T>(statusCode: number, responseJson: string): CommandResult<T> {
    return {
      statusCode,
      body: JSON.parse(responseJson) as T,
    };
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }
}
