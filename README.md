# Event-Driven Order Pipeline

**Day 13 of 21 Days of Advanced Backend & System Design. Topic: Event-Driven Architecture.**

Services announce what happened, and others react. Nobody calls each other directly.

You place an order. Five small services finish it together, only by sending and hearing events.
Then you stop one service, or kill another at the worst moment, and see that no event is lost.

> Products, stock, payments, shipping and messages are **simulated**. The services, databases, broker, crashes and timings are real.

## Screenshots and video

<!-- TODO (Tejas): add your screenshots here, for example ![Dashboard](docs/images/dashboard.png) -->

📷 *Screenshot: normal order. To be added.*

📷 *Screenshot: failure demo. To be added.*

🎥 *Video link: to be added.*

## Architecture

```mermaid
flowchart TB
  user([Browser]) -->|HTTP| dash[Dashboard<br/>viewer and demo control]
  dash -->|"PlaceOrder (a command, HTTP)"| orders

  subgraph services [Business services]
    orders[Orders<br/>+ outbox]
    inventory[Inventory]
    payment[Payment]
    shipping[Shipping]
    notifications[Notifications]
    analytics[Analytics<br/>added later]
  end

  orders <-->|events| mq{{RabbitMQ<br/>one queue per service}}
  inventory <-->|events| mq
  payment <-->|events| mq
  shipping <-->|events| mq
  mq -->|events| notifications
  mq -->|events| analytics
  mq -->|copy of every event| dash

  orders --- d1[(orders)]
  inventory --- d2[(inventory)]
  payment --- d3[(payment)]
  shipping --- d4[(shipping)]
  notifications --- d5[(notifications)]
  analytics --- d6[(analytics)]
```

| Service | Hears | Announces |
|---|---|---|
| orders | `StockReserved` `StockRejected` `PaymentCompleted` `PaymentFailed` `OrderShipped` (to update its status) | `OrderPlaced` |
| inventory | `OrderPlaced` | `StockReserved` or `StockRejected` |
| payment | `StockReserved` | `PaymentCompleted` or `PaymentFailed` |
| shipping | `PaymentCompleted` | `OrderShipped` |
| notifications | `OrderShipped` `PaymentFailed` `StockRejected` | nothing |
| analytics | `OrderPlaced` `PaymentCompleted` | nothing |

## Run it

You need only **Docker** (Docker Desktop on Windows and macOS, or Docker Engine with Compose v2 on Linux).
Use a recent Docker version, because the health checks use `start_interval` (Docker Engine 25 or newer).

The same command works on Windows (PowerShell), macOS and Linux:

```bash
docker compose up --build -d --wait
```

Then open **http://localhost:8013**. The first run downloads images, so it takes longer.

- **Windows:** start Docker Desktop first, with Linux containers (the default, using WSL 2).
- **macOS:** start Docker Desktop first. Intel and Apple Silicon both have images.
- **Linux:** your user must be allowed to use Docker. If you use rootless Docker, the dashboard cannot find `/var/run/docker.sock`, so the Stop, Start and demo buttons will not work.

You do not need a `.env` file. To change a port or a delay, copy `.env.example` to `.env` and edit it.

If you also have Node.js 22.18 or newer, there are short commands (run `npm install` once first, for the type check):

| Command | What it does |
|---|---|
| `npm start` | Start everything |
| `npm run logs` | Follow the story in the logs |
| `npm run demo:catch-up` | Failure demo 1 from the terminal |
| `npm run demo:crash` | Failure demo 2 from the terminal |
| `npm run analytics` | Add the analytics service to the running system |
| `npm run outbox` | Show the newest rows of the order service's outbox |
| `npm run stop` | Stop everything, keep the data |
| `npm run reset` | Stop everything and delete the data |

The RabbitMQ page is at http://localhost:15672 (user `demo`, password `local-demo-only`).

## Try the failure demo

Use the two buttons on the dashboard. They stop and kill **real containers**, and check the result at each step.

**1. Stop notifications.** The notification container is stopped. Three orders are placed and all three ship.
Three messages wait in the queue. The container starts again and handles all three.

**2. Crash order service.** The order service saves an order, and then kills its own process with `SIGKILL` before it sends the event.
The dashboard shows "0 events sent". The service starts again, finds the event in its outbox, and sends it. The order ships.

**By hand:**

```bash
docker compose stop notifications
```

Place some orders on the dashboard, then:

```bash
docker compose start notifications
```

**Stop the broker itself.** Orders are still accepted, and wait in the outbox:

```bash
docker compose stop rabbitmq
```

```bash
docker compose start rabbitmq
```

**Duplicates.** Press "Send OrderPlaced again" on the trace. The same event goes out twice, and each service skips the second one.

**Other paths.** "Gaming laptop" is over the simulated card limit, so payment fails. "Signed poster" has no stock.

## Add a service without touching the others

```bash
docker compose -f docker-compose.yml -f docker-compose.analytics.yml up -d --build --wait --no-deps analytics-db analytics
```

An Analytics card appears on the dashboard by itself. No other container restarts.
The git history shows it too: the commit "Add analytics service without changing any existing file" only creates files.

```bash
git log --stat -1 --grep="Add analytics service"
```

Analytics counts from the moment it joins. It cannot see older events (see "Known limits").

## Tests

| Command | What it tests | Needs |
|---|---|---|
| `npm run test:unit` | Event versions, trace timeline, and that no service imports or calls another | Node, after `npm install` |
| `npm run test:integration` | Outbox, duplicates, retries, dead letters and database isolation, with a real Postgres and RabbitMQ | Docker |
| `npm run test:e2e` | Normal order, payment failure, no stock and **both failure demos**, on the real running system | `npm start` first |
| `npm run test:analytics` | The added service counts orders | `npm run analytics` first |

GitHub Actions runs all of them: `.github/workflows/tests.yml`.

## Folder structure

```
services/
  shared/          Plumbing that every service uses
    events.ts        Event contracts and versions
    outbox.ts        Transactional outbox and its relay
    consumer.ts      Idempotent consumer, retries, dead letters
    broker.ts        RabbitMQ connection and publishing
    db.ts            Postgres connection and transactions
    messaging.sql    The outbox and processed_events tables
    service.ts       Start-up, health check, shutdown
    log.ts           The [EVENT-DRIVEN] log format
  orders/          place-order.ts is the heart of the outbox pattern, crash.ts is the demo crash
  inventory/ payment/ shipping/ notifications/
                   main.ts (start-up), handlers.ts (the logic), schema.sql (its own tables)
  analytics/       Added last, only new files
  dashboard/       Traces, live updates, Docker control and the two failure demos
web/               React dashboard
infra/postgres/    Creates one database and one login per service
scripts/demo.ts    Runs a failure demo from the terminal
tests/             unit, integration, e2e, analytics
docs/              CONCEPT, SPEECH, DEMO, LINKEDIN_POST
```

## Why these choices

- **RabbitMQ, not Kafka.** We need "each service has its own to-do list that waits when the service is down". That is what a RabbitMQ queue is. You can see the number of waiting messages, and it is light on a laptop. Kafka is better when you need to replay old events or handle very large streams.
- **PostgreSQL, one database per service.** One server to save memory, but separate databases and logins. A service gets "permission denied" if it tries another service's database, and a test checks this.
- **`rabbitmq-client` library.** It reconnects by itself and has built-in types. `amqplib` is more widely used, but we would have to write the reconnect code.
- **Node runs the TypeScript directly**, so the backend has no build step.

## Known limits

- **Failed payment does not give the stock back.** Proper undo steps come in the Saga project on Day 18.
- **A new service does not see old events.** RabbitMQ only fills a queue from the moment it exists. Kafka, or an import job, would solve this.
- **The dashboard can control Docker.** It mounts the Docker socket, which gives full control of the machine. It is only for a laptop. The ports open only on `127.0.0.1`. Do not put this on a public server.
- **Crashed services do not restart by themselves.** This is on purpose, so you can see the crash. A real system restarts them.
- **One copy of each service, one message at a time.** This keeps the order simple. `docs/CONCEPT.md` explains what changes with more copies.
- **Everything runs on one machine.** One Postgres and one RabbitMQ, so this shows the pattern, not high availability.
- **Outbox and processed_events grow forever.** A real system deletes old rows.
- **No login, and pressing "Place order" twice makes two orders.**
- The delay of 700 ms per service is simulated, so you can watch the event move. Set `SIMULATED_WORK_MS=0` in `.env` to see the real speed.

## Read more

- [docs/CONCEPT.md](docs/CONCEPT.md): the concept from zero
- [docs/SPEECH.md](docs/SPEECH.md): the video script
- [docs/DEMO.md](docs/DEMO.md): the recording plan
- [docs/LINKEDIN_POST.md](docs/LINKEDIN_POST.md): the post
