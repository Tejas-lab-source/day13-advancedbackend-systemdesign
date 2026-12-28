import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadEventError, createEvent, type OrderDetails, readEvent } from '../../services/shared/events.ts';

const data: OrderDetails = {
  orderId: 'o1', customer: 'Asha', itemId: 'keyboard', itemName: 'Keyboard', quantity: 1, amountPaise: 250_000,
};
const placed = () => createEvent({ type: 'OrderPlaced', producer: 'orders', correlationId: 'c1', data });

test('every event gets its own id, but keeps the correlation id', () => {
  const [a, b] = [placed(), placed()];
  assert.notEqual(a.eventId, b.eventId);
  assert.equal(a.correlationId, 'c1');
  assert.equal(a.causationId, null);
});

test('an event survives the trip through JSON', () => {
  const event = placed();
  assert.deepEqual(readEvent(JSON.parse(JSON.stringify(event))), event);
});

test('an old version 1 OrderPlaced is upgraded to version 2', () => {
  const { amountPaise: _, ...old } = data;
  const upgraded = readEvent({ ...placed(), version: 1, data: { ...old, amount: 199.99 } });
  assert.equal(upgraded.version, 2);
  assert.equal(upgraded.data.amountPaise, 19_999);
  assert.ok(!('amount' in upgraded.data));
});

test('a version we do not know is refused, not guessed', () => {
  assert.throws(() => readEvent({ ...placed(), version: 3 }), BadEventError);
});

test('broken messages are refused', () => {
  for (const bad of [null, 'text', {}, { ...placed(), type: 'Nope' }, { ...placed(), eventId: '' }]) {
    assert.throws(() => readEvent(bad), BadEventError);
  }
});
