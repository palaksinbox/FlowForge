import type { FastifyReply, FastifyRequest } from 'fastify';

export type Snapshot = { data: unknown; done: boolean };

export type EventStreamOptions = {
  /** Returns the current state, or null when it no longer exists. */
  load: () => Promise<Snapshot | null>;
  intervalMs: number;
  keepAliveMs?: number;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Server-Sent Events: sends `data:` whenever the loaded state changes, and closes once it is done.
 * The server reads the database on an interval, so this works with a single MongoDB node
 * (change streams would need a replica set). The browser's EventSource reconnects by itself.
 */
export async function streamSnapshots(req: FastifyRequest, reply: FastifyReply, opts: EventStreamOptions) {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no', // tell nginx not to buffer the stream
  });

  let open = true;
  req.raw.on('close', () => (open = false));

  let last = '';
  let lastWrite = Date.now();
  const keepAliveMs = opts.keepAliveMs ?? 15_000;

  try {
    while (open) {
      const snapshot = await opts.load();
      if (!snapshot) break;

      const json = JSON.stringify(snapshot.data);
      if (json !== last) {
        res.write(`data: ${json}\n\n`);
        last = json;
        lastWrite = Date.now();
      } else if (Date.now() - lastWrite > keepAliveMs) {
        res.write(': keep-alive\n\n');
        lastWrite = Date.now();
      }

      if (snapshot.done) {
        res.write('event: done\ndata: {}\n\n');
        break;
      }
      await sleep(opts.intervalMs);
    }
  } catch (err) {
    req.log.error({ err }, 'event stream failed');
  } finally {
    res.end();
  }
}
