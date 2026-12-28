// The event contracts. This is the only thing the services agree on.
import { randomUUID } from 'node:crypto';

// Every event carries the order details, so no service has to call back and ask for them.
export interface OrderDetails {
  orderId: string;
  customer: string;
  itemId: string;
  itemName: string;
  quantity: number;
  amountPaise: number; // money is a whole number of paise, never a decimal
}

export interface EventData {
  OrderPlaced: OrderDetails;
  StockReserved: OrderDetails;
  StockRejected: OrderDetails & { reason: string };
  PaymentCompleted: OrderDetails & { paymentId: string };
  PaymentFailed: OrderDetails & { reason: string };
  OrderShipped: OrderDetails & { trackingCode: string };
}

export type EventType = keyof EventData;

export interface AppEvent<T extends EventType = EventType> {
  eventId: string; // unique per event: used to skip duplicates
  type: T;
  version: number; // the shape of `data`
  correlationId: string; // same for every event of one order: used to follow it
  causationId: string | null; // the event that caused this one
  occurredAt: string;
  producer: string;
  data: EventData[T];
}

const CURRENT_VERSION: Record<EventType, number> = {
  OrderPlaced: 2, // v1 had `amount` in rupees, v2 has `amountPaise`
  StockReserved: 1,
  StockRejected: 1,
  PaymentCompleted: 1,
  PaymentFailed: 1,
  OrderShipped: 1,
};

export function createEvent<T extends EventType>(input: {
  type: T;
  data: EventData[T];
  producer: string;
  correlationId: string;
  causationId?: string;
}): AppEvent<T> {
  return {
    eventId: randomUUID(),
    type: input.type,
    version: CURRENT_VERSION[input.type],
    correlationId: input.correlationId,
    causationId: input.causationId ?? null,
    occurredAt: new Date().toISOString(),
    producer: input.producer,
    data: input.data,
  };
}

/** A message we can never process. Trying again will not help, so it goes to the dead-letter queue. */
export class BadEventError extends Error {}

/** Checks a message from the broker and upgrades old versions, so handlers only see the newest shape. */
export function readEvent(message: unknown): AppEvent {
  const event = message as AppEvent | null;
  if (typeof event !== 'object' || !event?.eventId || !event.correlationId || !event.data) {
    throw new BadEventError('message is not a valid event');
  }
  const newest = CURRENT_VERSION[event.type];
  if (!newest) throw new BadEventError(`unknown event type ${event.type}`);
  if (!(event.version >= 1 && event.version <= newest)) {
    throw new BadEventError(`cannot read ${event.type} version ${event.version}`);
  }
  if (event.type === 'OrderPlaced' && event.version === 1) {
    const { amount, ...rest } = event.data as OrderDetails & { amount: number };
    return { ...event, version: 2, data: { ...rest, amountPaise: Math.round(amount * 100) } };
  }
  return event;
}
