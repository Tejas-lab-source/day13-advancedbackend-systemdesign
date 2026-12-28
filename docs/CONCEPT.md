# Event-Driven Architecture, from zero

Read this once slowly. Then read the 10-line summary at the end just before you record.

## 1. The problem

Think of planning a birthday party by phone.
You call the cake shop and wait. Then you call the hall and wait. Then you call each friend and wait.
If one person does not pick up, you are stuck. You also need everybody's phone number.

Many backends work like this. A **service** is a small program with one job. In an online shop:

```
Order service -> calls Inventory -> calls Payment -> calls Shipping -> calls Email
```

This is a **synchronous call chain**. *Synchronous* means the caller waits for the answer. It has three problems:

- **It fails together.** If email is down, the whole order can fail, even though email is not important for the sale.
- **It is slow together.** The customer waits for the sum of all the steps.
- **It is tied together.** The caller must know every service it calls. To add analytics, you must change old code.

The third problem is called **tight coupling**. *Coupling* means how much one part depends on another.

## 2. The simple idea

Put a notice on a board, and do not call anyone.
The order service announces "an order was placed". It does not know who reads it.
Each service that cares reads the notice when it is ready, does its own job, and announces its own result.
That is event-driven architecture.

### Two words you must not mix up

| | Command | Event |
|---|---|---|
| Meaning | "Please do this" | "This already happened" |
| Name | `PlaceOrder` | `OrderPlaced` (past tense) |
| Who receives it | One known receiver | Nobody, one or many. The sender does not know |
| Can it be refused? | Yes | No. It is a fact. You can only react to it |

In this project, the browser sends a **command** over HTTP: place this order. The order service can refuse it, for example if the quantity is wrong. After it is saved, everything else is **events**.

## 3. How it works, step by step

A **broker** is a program that receives messages and passes them on. We use **RabbitMQ**.
A **queue** is a waiting line of messages inside the broker. Each service has its own queue.

```mermaid
sequenceDiagram
  actor C as Customer
  participant O as Orders
  participant MQ as RabbitMQ
  participant I as Inventory
  participant P as Payment
  participant S as Shipping
  participant N as Notifications

  C->>O: PlaceOrder (command, HTTP)
  Note over O: One transaction:<br/>save order + save event in outbox
  O-->>C: 201 Created (the customer stops waiting here)
  O->>MQ: OrderPlaced (sent by the outbox relay)
  MQ->>I: OrderPlaced
  Note over I: Reserve stock
  I->>MQ: StockReserved
  MQ->>P: StockReserved
  Note over P: Take payment (simulated)
  P->>MQ: PaymentCompleted
  MQ->>S: PaymentCompleted
  Note over S: Create shipment (simulated)
  S->>MQ: OrderShipped
  MQ->>N: OrderShipped
  Note over N: Tell the customer (simulated)
  Note over O,MQ: Orders also hears these events<br/>and updates its own status
```

1. The order service saves the order, and answers the customer right away.
2. It sends `OrderPlaced` to RabbitMQ. RabbitMQ puts a copy in the queue of each service that asked for this event.
3. Inventory takes the message from its queue, reserves stock, and announces `StockReserved`.
4. Payment, shipping and notifications do the same with the events they care about.

This style is called **choreography**: like dancers, each service knows its own steps, and there is no boss.
The other style is **orchestration**, where one service tells the others what to do. You will meet it again in the Saga project on Day 18.

**Loose coupling** means a service can change, stop or be added without breaking the others.
Here the services share only the event format. They do not share code logic, addresses or databases.

**Eventual consistency** means the services do not agree at every moment, but they agree after a short time.
For a second or two, the order exists, but no stock is reserved yet. That is normal here, and the UI must be honest about it: we say "Placed", not "Done".

## 4. How our code does it

### The event: `services/shared/events.ts`

Every event has the same envelope around its data:

```ts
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
```

A **correlation ID** is one ID that is copied onto every event of the same order.
With five services, you have five logs. Search all of them for one correlation ID, and you see the full story. Our trace timeline is built this way.

### The dual-write problem

The order service must do two things: save the order in the database, and send the event to RabbitMQ.
These are two different systems. No normal transaction covers both. A **transaction** is a group of database changes that all happen, or none happen.

- Save first, then crash: the order exists, but nobody hears about it. The customer waits forever.
- Send first, then the save fails: others ship an order that does not exist.

This is the **dual-write problem**. A `try/catch` cannot fix it, because a crashed process does not run its `catch`.

### The outbox pattern: `services/orders/place-order.ts`

The trick: do not write to two systems. Write to **one**. The event is first saved in a normal table called `outbox`, in the same database and the same transaction as the order.

```ts
await inTransaction(db, async (tx) => {
  const { orderId, itemId, amountPaise } = event.data;
  await tx.query(
    `INSERT INTO orders (order_id, correlation_id, customer, item_id, quantity, amount_paise)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [orderId, event.correlationId, customer, itemId, quantity, amountPaise],
  );
  await saveToOutbox(tx, event);
});
```

Now a second part, the **relay**, looks into the outbox four times a second and sends what is not sent yet. From `services/shared/outbox.ts`:

```ts
for (const row of rows) {
  await publish(row.event);
  // A crash right here would send the event again after restart.
  // That is fine: consumers skip duplicates. "At least once", never "lost".
  // clock_timestamp() is the real time now. In Postgres, now() means "when the transaction started".
  await tx.query('UPDATE outbox SET published_at = clock_timestamp() WHERE id = $1', [row.id]);
}
```

`publish` waits until RabbitMQ confirms it has the message. Only then do we mark the row as sent.
Inventory, payment and shipping also save data and send an event, so they use the same outbox code.

### Idempotent consumers: `services/shared/consumer.ts`

A **consumer** is the code that receives messages. The outbox can send an event twice, and RabbitMQ can deliver a message twice, for example if a service dies before it says "done". This is **at-least-once delivery**.

**Idempotent** means: doing it twice has the same result as doing it once. A lift button is idempotent. You can press it five times, and the lift comes once.

Each service has a table `processed_events`, where the event ID is the primary key:

```ts
const inserted = await tx.query(
  'INSERT INTO processed_events (event_id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING',
  [event.eventId, event.type],
);
if (inserted.rowCount === 0) {
  // ... count it, then:
  return 'duplicate';
}
for (const next of await handler(event, tx)) {
```

The important part: "I have seen this event", the business change and the next event are all in **one transaction**. If the service crashes in the middle, all of it is undone, and the message is delivered again.

### A handler: `services/inventory/handlers.ts`

So the business code stays small. It gets an event, changes its own tables, and returns the next event:

```ts
OrderPlaced: async (event, tx) => {
  const { itemId, quantity } = event.data;
  // Check and update in one statement, so two orders can never take the same last item.
  const result = await tx.query(
    `UPDATE stock SET available = available - $2, reserved = reserved + $2
     WHERE item_id = $1 AND available >= $2`,
    [itemId, quantity],
  );
  if (result.rowCount === 1) return [{ type: 'StockReserved', data: event.data }];
  return [{ type: 'StockRejected', data: { ...event.data, reason: 'out of stock' } }];
},
```

### Event schema versions

A **schema** is the shape of the data. Events live in queues, so old and new shapes can exist at the same time. You cannot change all services in the same second.

- **Safe change:** add a new optional field. Old readers ignore it.
- **Breaking change:** rename, remove or change the meaning of a field. This needs a new version.

Our `OrderPlaced` had `amount` in rupees in version 1. Version 2 has `amountPaise`. `readEvent()` upgrades an old event, so the handlers only know the new shape:

```ts
if (event.type === 'OrderPlaced' && event.version === 1) {
  const { amount, ...rest } = event.data as OrderDetails & { amount: number };
  return { ...event, version: 2, data: { ...rest, amountPaise: Math.round(amount * 100) } };
}
```

For a breaking change, the order of work matters: **first update every reader, then the sender**. A version we do not know is refused, not guessed.

### Each service owns its data

Every service has its own database and its own login (`infra/postgres/01-create-databases.sh`). If inventory tries to open the orders database, Postgres says "permission denied". If services shared tables, a change in one table would break the others, and we would have tight coupling again.

### Adding analytics

`services/analytics/` only listens to `OrderPlaced` and `PaymentCompleted`. We added new files and changed none. The dashboard finds it by a Docker label.

## 5. What happens when things fail

| What fails | What happens |
|---|---|
| Notifications is down | Its queue keeps the messages. Orders still ship. After a restart it catches up. **Demo 1** |
| Orders dies after saving, before sending | The event is safe in the outbox. After a restart the relay sends it. **Demo 2** |
| Orders dies after sending, before marking it as sent | The event is sent twice. Consumers skip the second one |
| A consumer dies in the middle of its work | Its transaction is undone. RabbitMQ delivers the message again |
| RabbitMQ is down | Orders are still accepted and wait in the outbox. Everything else pauses |
| The order service itself is down | New orders are **not** possible. Events do not fix that. You need more copies of it |
| A handler always fails (a bug) | After the first try and 5 retries, the message moves to a **dead-letter queue**: a place for messages that a person must look at. Other messages can continue |
| Payment is refused | `PaymentFailed` is announced and the customer is told. The stock stays reserved. Giving it back is an undo step, which is the Saga project on Day 18 |

A detail for demo 1: RabbitMQ keeps the messages on disk, because our queues are **durable** (they stay after a restart).

## 6. Many servers and many users

- **More copies of one service.** Start three payment processes on the same queue. RabbitMQ gives each message to one of them. This is called **competing consumers**. It works here because duplicates are checked in the database, not in memory.
- **Order is no longer guaranteed.** With several copies, `OrderShipped` can be handled before `PaymentCompleted`. Our order service already ignores a late status (`status_step` in `services/orders/handlers.ts`). For a stricter order, send all events of one order to the same consumer. Kafka does this with a key such as the order ID.
- **More copies of the outbox relay.** The query uses `FOR UPDATE SKIP LOCKED`, so two relays do not take the same rows. At large scale, teams often read the database's change log in place of asking again and again. This is **change data capture**, for example with Debezium.
- **A sudden rush.** The queue takes the extra messages, and services work at their own speed. But if messages come in faster than they go out all day, the queue only grows. So watch the queue length, and set an alarm on it.
- **The broker must not be one machine.** Run a RabbitMQ cluster with three nodes. Our queues are **quorum queues**, which are made to be copied to several nodes. On a laptop there is only one.
- **Clean up.** Delete old rows from `outbox` and `processed_events`. Keep processed IDs for longer than a message could still come back.

We did not run a load test, so this project gives no "events per second" number.

## 7. When to use it, and when not to

**Use it when**
- several services care about the same fact
- the work can happen a little later: email, shipping, reports
- one part must keep working when another part is down

**Do not use it when**
- the user needs the answer now, for example "is this password correct?"
- it is one small app with one team. A normal function call is simpler
- all data must agree at every moment

### The real costs

- **Harder debugging.** There is no single place to read the whole flow, and no single error trace. You need correlation IDs, good logs and tracing.
- **Delayed consistency.** A page can show old data for a moment. You must design for it.
- **More to run.** A broker, outbox tables, duplicate checks and dead-letter queues.
- **Contracts live long.** An event that others read is a promise. Changing it needs care.

### Compared with the alternatives

| | Direct calls (HTTP, gRPC) | One app, one database | Events with RabbitMQ (this project) | Events with Kafka |
|---|---|---|---|---|
| Caller waits? | Yes | Yes | No | No |
| If a receiver is down | The call fails | Does not apply | Messages wait in its queue | Events wait in the log |
| Add a new reader | Often change the caller | Change the app | Add a queue | Add a consumer group |
| New reader sees old events? | No | It can read the tables | No | Yes, while Kafka still keeps them |
| Data agrees | Right away inside one service only | Right away | After a delay | After a delay |
| Easy to debug? | Medium | Easy | Harder | Harder |
| Best for | Questions that need an answer now | Small teams and new products | Work queues and flexible routing | Very large streams and replay |

**Why RabbitMQ here?** We need one waiting line per service, and we want to see it fill and empty. It is also light on a laptop. The patterns (outbox, idempotency, correlation ID) are the same with Kafka.

## 8. Common mistakes and wrong beliefs

1. **"Events mean nothing can fail."** Work still fails. It fails later, and in one place. You must watch the queues.
2. **"RabbitMQ delivers exactly once."** No. Plan for at least once, and make consumers idempotent. The *effect in our database* happens once. That is different from the *message* arriving once.
3. **"Save, then publish, is good enough."** It works until a crash comes between the two lines. That is what demo 2 shows.
4. **"The outbox removes duplicates."** It does the opposite: it can create them. It promises "not lost". The processed-events table handles the duplicates.
5. **"The processed-events table protects everything."** Only changes in the same database. A real email is outside the transaction, so a crash can still send it twice. For a real payment provider, also send it an idempotency key.
6. **Commands dressed as events.** `SendEmailNow` is a command. `OrderShipped` is an event.
7. **Sharing one database.** Then the services are still tightly coupled, and you also have a broker to run.
8. **"The correlation ID is the event ID."** No. The event ID is different for every event, and is used for duplicates. The correlation ID is the same for the whole order, and is used for tracing.
9. **"Loose coupling means no coupling."** Services still depend on the event format.

## 9. Interview questions

**1. What is the difference between a command and an event?**
A command asks one receiver to do something, and can be refused. An event says something already happened. The sender does not know or care who listens.

**2. What is the dual-write problem?**
You must change two systems, such as a database and a broker, but no transaction covers both. A crash between the two leaves them out of step.

**3. How does the transactional outbox solve it?**
Save the event in a table in the same transaction as the business data. A relay then reads the table and publishes. After a crash, unsent rows are still there.

**4. Can the outbox publish an event twice?**
Yes, if it crashes after publishing and before marking the row as sent. So delivery is at least once, and consumers must be idempotent.

**5. How do you make a consumer idempotent?**
Store each event ID in a table with a unique key, in the same transaction as the business change. If the ID is already there, skip the event.

**6. What is eventual consistency, and how do you explain it to a user?**
Services agree after a short delay. The screen shows an honest status, such as "Order placed, payment in progress".

**7. How do you change an event format safely?**
Prefer adding optional fields. For a breaking change, add a version, update all readers first, then the sender, and keep supporting old events that are still in queues.

**8. How do you debug an order that got stuck?**
Search all logs for its correlation ID and find the last event. Then check the next service: is it running, how long is its queue, and is the message in the dead-letter queue?

## 10. The 10-line summary

1. A call chain fails together: if one service is down, the order can fail.
2. With events, a service announces a fact, and others react.
3. A command is a request. An event is a fact in the past tense.
4. Each service has its own queue, so messages wait when it is down.
5. Saving to a database and sending to a broker is a dual write. A crash in between loses the event.
6. The outbox saves the order and the event in one transaction, and a relay sends it later.
7. Events can arrive twice, so each service remembers the event IDs it has handled.
8. The correlation ID is the same on every event of one order, so we can trace it.
9. New services can join without changing old ones. We proved it with analytics.
10. The cost: data agrees a little later, and debugging is harder.
