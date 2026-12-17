import type { Logger } from '@flowforge/platform/server';

/**
 * Process-level safety net, installed once by each app's main.ts.
 *
 * - An unexpected error anywhere (outside a request or a node, which handle their own) is logged
 *   with its stack, then the process exits with code 1. A process in an unknown state should not keep
 *   serving; the platform restarts it, and runs it held are recovered when their leases expire.
 * - SIGTERM/SIGINT run `shutdown` once, however many signals arrive.
 */
export function installProcessHandlers(logger: Logger, shutdown: () => Promise<void>) {
  const fatal = (kind: string) => (error: unknown) => {
    const e = error instanceof Error ? error : new Error(String(error));
    logger('error', kind, { error: e.message, stack: e.stack });
    process.exit(1);
  };
  process.on('uncaughtException', fatal('uncaught exception'));
  process.on('unhandledRejection', fatal('unhandled promise rejection'));

  let shuttingDown = false;
  const onSignal = (signal: string) => async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger('info', 'shutting down', { signal });
    try {
      await shutdown();
      process.exit(0);
    } catch (e) {
      fatal('shutdown failed')(e);
    }
  };
  process.on('SIGTERM', onSignal('SIGTERM'));
  process.on('SIGINT', onSignal('SIGINT'));
}
