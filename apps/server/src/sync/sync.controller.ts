import { Controller, Get, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { SseBroadcastService } from './sse-broadcast.service';
import { AuthGuard } from '../auth/auth.guard';

/**
 * Foreground real-time invalidation stream.
 *
 * The single REST authority owns writes; this endpoint only tells connected
 * clients which collections changed so they can invalidate their persisted
 * TanStack Query cache. RxDB collection pull/push endpoints were retired.
 */
@Controller('sync')
@UseGuards(AuthGuard)
export class SyncController {
  constructor(private readonly sseBroadcast: SseBroadcastService) {}

  // Stream: GET /sync/stream (Server-Sent Events)
  @Get('stream')
  stream(@Req() req: Request, @Res() res: Response) {
    const userId = req.user.userId!;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering
    res.flushHeaders();

    // Register this connection for broadcast notifications.
    const unregister = this.sseBroadcast.register(userId, res);

    // Named heartbeat lets the client reset its inactivity watchdog while also
    // keeping the connection alive through proxies/load balancers.
    const heartbeat = setInterval(() => {
      res.write('event: HEARTBEAT\ndata: {}\n\n');
    }, 15000);

    res.on('close', () => {
      unregister();
      clearInterval(heartbeat);
      res.end();
    });
  }
}
