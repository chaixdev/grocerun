import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';

/**
 * How long a persisted command result stays replayable. Older rows are pruned
 * lazily (see {@link IdempotencyService.maybePruneExpiredCommands}).
 */
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Minimum delay between two lazy prune attempts. The prune is best-effort and
 * must never add latency to a request, so it runs fire-and-forget at most once
 * per window per process.
 */
const PRUNE_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Marker for a `(userId, key)` primary-key collision on
 * `ProcessedCommand.create`. Keeping this distinct from a domain `P2002`
 * prevents handler-level unique violations from being misclassified as an
 * idempotency race (which would surface as a 500 and poison outbox retries).
 */
class ProcessedCommandRaceError extends Error {
  constructor() {
    super('ProcessedCommand unique constraint race');
    this.name = 'ProcessedCommandRaceError';
  }
}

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
  private readonly logger = new Logger(IdempotencyService.name);
  private lastPruneAt = 0;

  constructor(private prisma: PrismaService) {}

  async execute<T>(
    userId: string,
    key: string | undefined,
    handler: (tx: Prisma.TransactionClient) => Promise<CommandResult<T>>,
  ): Promise<CommandResult<T>> {
    this.maybePruneExpiredCommands();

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
          try {
            await tx.processedCommand.create({
              data: {
                userId,
                key,
                statusCode: result.statusCode,
                responseJson: JSON.stringify(result.body),
              },
            });
          } catch (error) {
            // Only a collision on the `(userId, key)` primary key is an
            // idempotency race. Every other unique violation is a domain error
            // and must propagate untouched.
            if (this.isUniqueConstraintError(error)) {
              throw new ProcessedCommandRaceError();
            }
            throw error;
          }
        }

        return result;
      });
    } catch (error) {
      // Two concurrent first-time retries can both miss the initial read and
      // race on the compound primary key. The winner's response is authoritative.
      if (this.isProcessedCommandRace(error)) {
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

  /**
   * Fire-and-forget GC for expired command results, throttled per process.
   * Failures (e.g. a transient SQLite lock) are logged and never surfaced to
   * the caller.
   */
  private maybePruneExpiredCommands(): void {
    const now = Date.now();
    if (now - this.lastPruneAt < PRUNE_INTERVAL_MS) {
      return;
    }
    this.lastPruneAt = now;

    const cutoff = new Date(now - RETENTION_MS);

    void this.prisma.processedCommand
      .deleteMany({ where: { createdAt: { lt: cutoff } } })
      .catch((error: unknown) => {
        this.logger.warn(
          `Failed to prune processed commands older than ${cutoff.toISOString()}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
  }

  private isProcessedCommandRace(error: unknown): boolean {
    if (error instanceof ProcessedCommandRaceError) {
      return true;
    }
    // Defensive: some drivers wrap callback errors; match the marker by name.
    return (
      typeof error === 'object' &&
      error !== null &&
      (error as { name?: unknown }).name === 'ProcessedCommandRaceError'
    );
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
