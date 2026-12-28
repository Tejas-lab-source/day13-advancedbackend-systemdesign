// The two failure demos. Every step does something real and then checks it.
// Nothing here is acted: if a check fails, the demo shows FAILED.
import { setTimeout as sleep } from 'node:timers/promises';
import type { Logger } from '../shared/log.ts';
import type { ServiceStatus } from './services.ts';
import type { Trace } from './traces.ts';

export interface DemoState {
  name: 'catch-up' | 'crash' | null;
  status: 'idle' | 'running' | 'passed' | 'failed';
  steps: { title: string; detail: string; status: 'running' | 'done' | 'failed' }[];
}

export interface DemoTools {
  services: () => Promise<ServiceStatus[]>;
  switchService: (name: string, action: 'start' | 'stop') => Promise<void>;
  placeOrder: (customer: string) => Promise<{ correlationId: string }>;
  armCrash: () => Promise<void>;
  traces: (correlationIds: string[]) => Promise<Trace[]>;
  onChange: (state: DemoState) => void;
  log: Logger;
  pauseMs: number;
}

async function waitUntil(what: string, check: () => Promise<boolean>, timeoutMs = 40_000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`waited too long for: ${what}`);
    await sleep(200);
  }
}

const hasEvent = (trace: Trace, type: string) => trace.events.some((event) => event.type === type);
const handledBy = (trace: Trace, service: string) => trace.work.some((work) => work.service === service);

export function createDemoRunner(tools: DemoTools) {
  let state: DemoState = { name: null, status: 'idle', steps: [] };

  /** `action` does the step, and returns one line that says what really happened. */
  async function step(title: string, action: () => Promise<string>) {
    const current: DemoState['steps'][number] = { title, detail: '', status: 'running' };
    state.steps.push(current);
    tools.onChange(state);
    try {
      current.detail = await action();
      current.status = 'done';
    } catch (error) {
      current.detail = error instanceof Error ? error.message : String(error);
      current.status = 'failed';
      throw error;
    } finally {
      tools.onChange(state);
    }
    await sleep(tools.pauseMs); // time for the viewer to read
  }

  const status = async (name: string) => (await tools.services()).find((service) => service.name === name);
  const isUp = (name: string) => async () => (await status(name))?.state === 'up';

  async function startEverything() {
    for (const service of await tools.services()) {
      if (service.state === 'down') await tools.switchService(service.name, 'start');
    }
    await waitUntil('all services to be up', async () => (await tools.services()).every((s) => s.state === 'up'));
  }

  async function catchUp() {
    const ids: string[] = [];
    await step('Stop the notification service', async () => {
      await tools.switchService('notifications', 'stop');
      await waitUntil('notifications to stop', async () => (await status('notifications'))?.state === 'down');
      return `Container is really stopped: ${(await status('notifications'))?.statusText}`;
    });
    await step('Place 3 orders', async () => {
      for (const customer of ['Asha', 'Ravi', 'Meera']) ids.push((await tools.placeOrder(customer)).correlationId);
      return 'All 3 got "201 Created"';
    });
    await step('Orders still finish without notifications', async () => {
      await waitUntil('3 orders to ship', async () =>
        (await tools.traces(ids)).filter((trace) => hasEvent(trace, 'OrderShipped')).length === 3);
      await waitUntil('3 messages in the queue', async () => ((await status('notifications'))?.queueWaiting ?? 0) >= 3);
      return `3 of 3 shipped. ${(await status('notifications'))?.queueWaiting} messages wait in the queue`;
    });
    await step('Start the notification service again', async () => {
      await tools.switchService('notifications', 'start');
      await waitUntil('notifications to start', isUp('notifications'));
      return 'Container is running again';
    });
    await step('It catches up by itself', async () => {
      await waitUntil('3 notifications', async () =>
        (await tools.traces(ids)).filter((trace) => handledBy(trace, 'notifications')).length === 3);
      return `3 of 3 customers notified. Queue: ${(await status('notifications'))?.queueWaiting} waiting`;
    });
  }

  async function crash() {
    let id = '';
    const trace = async () => (await tools.traces([id]))[0];
    await step('Arm the crash in the order service', async () => {
      await tools.armCrash();
      return 'It will be killed after saving the next order, before sending the event';
    });
    await step('Place 1 order', async () => {
      id = (await tools.placeOrder('Kiran')).correlationId;
      return `Got "201 Created". Trace ${id.slice(0, 8)}`;
    });
    await step('The order service is killed', async () => {
      await waitUntil('orders to die', async () => (await status('orders'))?.state === 'down');
      return `${(await status('orders'))?.statusText} (137 = killed with kill -9)`;
    });
    await step('Check: did the event get out?', async () => {
      const sent = (await trace())?.events.length ?? 0;
      if (sent !== 0) throw new Error(`expected 0 events, but saw ${sent}`);
      return '0 events sent. The order is saved, but nobody else knows about it';
    });
    await step('Start the order service again', async () => {
      await tools.switchService('orders', 'start');
      await waitUntil('orders to start', isUp('orders'));
      return 'The outbox relay looks for events that were never sent';
    });
    await step('The outbox sends the saved event', async () => {
      await waitUntil('the order to ship', async () => {
        const current = await trace();
        return current !== undefined && hasEvent(current, 'OrderShipped');
      });
      const event = (await trace())!.events.find((e) => e.type === 'OrderPlaced')!;
      const waited = (Date.parse(event.publishedAt) - Date.parse(event.occurredAt)) / 1000;
      return `Event sent ${waited.toFixed(1)} s after it was saved. The order shipped`;
    });
  }

  return {
    state: () => state,
    /** Returns false if a demo is already running. */
    start(name: 'catch-up' | 'crash'): boolean {
      if (state.status === 'running') return false;
      state = { name, status: 'running', steps: [] };
      tools.onChange(state);
      (async () => {
        try {
          await startEverything();
          await (name === 'catch-up' ? catchUp() : crash());
          state.status = 'passed';
        } catch (error) {
          state.status = 'failed';
          tools.log.error(`demo ${name}`, error);
          await startEverything().catch(() => {}); // do not leave a service stopped
        }
        tools.onChange(state);
      })();
      return true;
    },
  };
}
