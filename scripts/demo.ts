// Runs a failure demo from the terminal: node scripts/demo.ts catch-up | crash
// It presses the same button as the dashboard and prints each step. Exit code 1 means it failed.
import { setTimeout as sleep } from 'node:timers/promises';
import type { DemoState } from '../services/dashboard/demo.ts';

const base = process.env.DASHBOARD_URL ?? `http://127.0.0.1:${process.env.DASHBOARD_PORT ?? 8013}`;
const name = process.argv[2];
if (name !== 'catch-up' && name !== 'crash') {
  console.error('Use: node scripts/demo.ts catch-up | crash');
  process.exit(1);
}

const started = await fetch(`${base}/api/demo/${name}`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: '{}',
});
if (!started.ok) {
  console.error(await started.text());
  process.exit(1);
}

let printed = 0;
for (;;) {
  const demo = (await (await fetch(`${base}/api/demo`)).json()) as DemoState;
  for (const step of demo.steps.slice(printed)) {
    if (step.status === 'running') break;
    printed += 1;
    console.log(`${step.status === 'done' ? 'OK  ' : 'FAIL'} ${step.title}\n     ${step.detail}`);
  }
  if (demo.status !== 'running') {
    console.log(`\n${demo.status.toUpperCase()}`);
    process.exit(demo.status === 'passed' ? 0 : 1);
  }
  await sleep(200);
}
