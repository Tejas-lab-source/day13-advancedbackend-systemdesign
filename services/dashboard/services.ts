// Builds the status card of each service: is it running, how many messages wait, its key numbers.
import type { Connection } from 'rabbitmq-client';
import type { Stat } from '../shared/service.ts';
import { listContainers } from './docker.ts';

export interface ServiceStatus {
  name: string;
  state: 'up' | 'starting' | 'down';
  statusText: string;
  queueWaiting: number | null; // null: the queue does not exist yet, or the broker is down
  deadLetters: number;
  stats: Stat[];
  duplicatesSkipped: number;
}

async function queueLength(rabbit: Connection, queue: string): Promise<number | null> {
  try {
    // passive: only look, never create.
    return (await rabbit.queueDeclare({ queue, passive: true })).messageCount;
  } catch {
    return null;
  }
}

async function askService(name: string) {
  try {
    const response = await fetch(`http://${name}:3000/stats`, { signal: AbortSignal.timeout(1000) });
    if (!response.ok) return null;
    return (await response.json()) as { stats: Stat[]; duplicatesSkipped: number };
  } catch {
    return null;
  }
}

export async function getServices(project: string, rabbit: Connection): Promise<ServiceStatus[]> {
  const containers = await listContainers(project);
  return Promise.all(
    containers.map(async ({ name, state, statusText }) => {
      const running = state === 'running';
      const [answer, waiting, dead] = await Promise.all([
        running ? askService(name) : null,
        rabbit.ready ? queueLength(rabbit, name) : null,
        rabbit.ready ? queueLength(rabbit, `${name}.dead`) : null,
      ]);
      return {
        name,
        state: answer ? 'up' : running ? 'starting' : 'down',
        statusText,
        queueWaiting: waiting,
        deadLetters: dead ?? 0,
        stats: answer?.stats ?? [],
        duplicatesSkipped: answer?.duplicatesSkipped ?? 0,
      };
    }),
  );
}
