// The shapes the dashboard backend sends, and the calls we make to it.
export interface ServiceStatus {
  name: string;
  state: 'up' | 'starting' | 'down';
  statusText: string;
  queueWaiting: number | null;
  deadLetters: number;
  stats: { label: string; value: number | string }[];
  duplicatesSkipped: number;
}

export interface Trace {
  correlationId: string;
  orderId: string;
  acceptedAt: string;
  events: {
    eventId: string;
    type: string;
    version: number;
    producer: string;
    occurredAt: string;
    publishedAt: string;
    data: { customer: string; itemName: string; quantity: number };
  }[];
  work: {
    service: string;
    eventId: string;
    eventType: string;
    startedAt: string;
    finishedAt: string;
    outcome: 'handled' | 'duplicate';
  }[];
}

export interface DemoState {
  name: 'catch-up' | 'crash' | null;
  status: 'idle' | 'running' | 'passed' | 'failed';
  steps: { title: string; detail: string; status: 'running' | 'done' | 'failed' }[];
}

export interface Activity {
  kind: 'published' | 'handled' | 'duplicate' | 'accepted';
  service: string;
  eventType: string | null;
  id: string;
  seq: number; // added in the browser: the same event can appear twice
}

export interface Item {
  itemId: string;
  name: string;
  pricePaise: number;
  note: string;
}

export async function get<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function post<T>(path: string, body: unknown = {}): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error ?? `HTTP ${response.status}`);
  return answer;
}
