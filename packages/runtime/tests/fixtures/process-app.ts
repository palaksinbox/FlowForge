// Child process used by process.test.ts. MODE=signal: waits for signals. MODE=crash: rejects a promise.
import { jsonLogger } from '@flowforge/platform/server';
import { installProcessHandlers } from '../../src/process';

let shutdowns = 0;
installProcessHandlers(jsonLogger, async () => {
  shutdowns++;
  await new Promise((r) => setTimeout(r, 200));
  console.log(JSON.stringify({ msg: 'shutdown done', shutdowns }));
});
console.log(JSON.stringify({ msg: 'ready' }));
if (process.env.MODE === 'crash') void Promise.reject(new Error('boom in a background task'));
setInterval(() => {}, 1000);
