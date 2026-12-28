# Speech

Word count: 229 words (about 1.5 minutes)

You order something from an online shop. The order service calls payment, then shipping, then email. If email is down, the whole order can fail. That is a bad reason to lose a sale.

Event-driven design changes this. Think of a notice board at college. You put up one notice. You don't call every student. Each person reads it when they are ready.

In my project, the order service announces one thing: order placed. Inventory hears it and reserves the stock. Then payment reacts, then shipping, then notifications. No service calls another one. RabbitMQ carries the messages.

Now let's break it. I stop the notification service and place three orders. All three still ship. Three messages wait in the queue. I start it again, and it catches up.

Next, I kill the order service after it saves an order, but before it sends the event. The order is saved, but nobody knows. When it starts again, the event still goes out. That works because the order and event were saved together, in one database transaction. This is called the outbox pattern.

With more users, I can run more copies of a busy service. I can also add a new one, like analytics, without changing the others.

The cost: updates arrive a little later, and bugs are harder to trace. I learned this: save what happened first, then tell everyone.

## 30-second version

Word count: 81 words

In many systems, services call each other one by one. If one is down, the order fails.

In my project, services only announce what happened. Order placed. Stock reserved. Payment completed. Others listen and react.

I stop the notification service, and three orders still ship. When it comes back, it catches up. Then I kill the order service before it sends its event. The event still goes out, because it was saved together with the order. That is the outbox pattern.
