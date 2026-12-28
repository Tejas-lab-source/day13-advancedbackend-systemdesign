🚀 Day 13/21 (Advanced Backend & System Design) — Event-Driven Architecture → Event-Driven Order Pipeline

Problem:
Services that call each other in a chain also fail in a chain.

Order → Payment → Shipping → Email ❌
(email is down, so the order fails)

With events:

Order → [ OrderPlaced ] → RabbitMQ
              ├→ Inventory
              └→ Analytics
(each service has its own queue and works at its own speed)

How it works:
1. A service announces a fact, like "OrderPlaced". It does not know who listens.
2. Every service has its own queue. If the service is down, messages wait there.
3. The order and its event are saved in one database transaction (outbox). A relay sends the event later.
4. The same event can arrive twice, so each service remembers the event IDs it has handled.
5. One correlation ID on every event lets me trace an order across all services.

Definitions:
• Event: a fact that already happened (OrderPlaced)
• Command: a request to do something (PlaceOrder)
• Eventual consistency: services agree after a short delay, not instantly
• Idempotent: doing it twice has the same result as doing it once

The Project:
5 small services, each with its own database. Node.js, TypeScript, RabbitMQ, PostgreSQL, React and Docker. Payments and shipping are simulated, but the failures are real:
✅ Stopped notifications and placed 3 orders. All 3 shipped, and it caught up after restart
✅ Killed the order service after saving, before sending. The outbox still sent the event
✅ Added an analytics service without changing any existing service

Real logs from the crash test:
[EVENT-DRIVEN] 21:07:13.811 orders        | DEMO: order is saved, event is NOT sent yet ... killing the process now
[EVENT-DRIVEN] 21:07:21.593 orders        | outbox -> sent OrderPlaced corr=9bdd5441  <-- RECOVERED: saved before this process started
[EVENT-DRIVEN] 21:07:22.293 inventory     | handled OrderPlaced corr=9bdd5441

The cost: data is updated a little later, and debugging is harder. If you need the answer right now, a direct call is still the better choice.

💼 Open to Backend & Distributed Systems opportunities

Code -> https://github.com/Tejas-lab-source/day13-advancedbackend-systemdesign

#SystemDesign #BackendDevelopment #EventDrivenArchitecture #RabbitMQ #NodeJS #Microservices
