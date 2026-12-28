// DEMO ONLY: a real crash, at the worst possible moment.
// The relay calls crashIfArmed() after it finds a saved event and before it sends it.
import { setTimeout as sleep } from 'node:timers/promises';
import { createLogger } from '../shared/log.ts';

const log = createLogger('orders');
let armed = false; // only in memory, so the restarted process does not crash again

export function armCrash() {
  armed = true;
  log.info('DEMO: crash armed. The next order will be saved, then this process will be killed');
}

export async function crashIfArmed() {
  if (!armed) return;
  await sleep(200); // let the "201 Created" answer reach the customer first
  log.info('DEMO: order is saved, event is NOT sent yet ... killing the process now');
  process.kill(process.pid, 'SIGKILL'); // same as "kill -9": no clean-up code can run
  await sleep(60_000); // never continue to the publish step
}
