# Recording plan

Total: about 1 minute 35 seconds. The times are a guide. Speak at your normal speed.

## Before recording

1. Start Docker Desktop. Close heavy apps, and turn off notifications on your laptop.
2. Start with clean data. **This deletes the old demo orders:**
   ```bash
   npm run reset
   ```
   ```bash
   npm start
   ```
3. Build analytics now, so it starts quickly in the video:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.analytics.yml build analytics
   ```
4. Open http://localhost:8013 in a full-screen window (F11) at 1920 x 1080 and 100% zoom. Choose light or dark mode.
5. Check that all 5 cards say "Running".
6. Open a terminal with large text, and type this, but **do not press Enter yet**:
   ```bash
   npm run analytics
   ```
7. Do one full practice run. Then repeat step 2, so the numbers start from zero.

No Node.js on your laptop? Use the full `docker compose` commands from the README in place of the `npm` ones.

## The plan

| Time | Click or show | Line of the speech |
|---|---|---|
| 0:00 - 0:15 | Dashboard with 5 running cards. Do not click yet. | "You order something from an online shop..." |
| 0:15 - 0:27 | Move the mouse slowly along the blue RabbitMQ bar, then over the cards. | "Event-driven design changes this. Think of a notice board..." |
| 0:27 - 0:41 | Click **Place order** as you start this line. Cards flash one by one, and the trace timeline fills. | "In my project, the order service announces one thing..." |
| 0:41 - 0:55 | Click **1. Stop notifications**. Point at the red card, then at the **3** in its queue. It takes about 16 seconds, so wait for the green PASSED before the next click. | "Now let's break it..." |
| 0:55 - 1:20 | Click **2. Crash order service**. Point at the red Orders card, then at **0 events sent so far**. After the restart, point at the long orange bar: the time the event waited in the outbox. | "Next, I kill the order service..." |
| 1:20 - 1:29 | Switch to the terminal and press Enter. Switch back. The **Analytics** card appears. | "With more users..." |
| 1:29 - 1:37 | Stay on the dashboard with all 6 cards. | "The cost..." |

In my test run, each demo button took about 17 seconds in total. If a demo is slower than your speech, pause, or cut the waiting time when you edit.
To make the demos faster, put `DEMO_PAUSE_MS=1500` in `.env` and run `npm start` again.

## Nice extra shots

- The logs, in a second terminal: `npm run logs`. Look for the line with `RECOVERED`.
- The outbox table: `npm run outbox`. Run it while the order service is dead: `published_at` is empty. After the restart it has a time.
- The button "Send OrderPlaced again": the card shows "Duplicates skipped".

## If something goes wrong

| Problem | What to do |
|---|---|
| The page does not open | Run `docker compose ps`. Every service must say "healthy". Look at the errors with `docker compose logs`. |
| "port is already allocated" | Copy `.env.example` to `.env`, change `DASHBOARD_PORT` or `RABBITMQ_UI_PORT`, and run `npm start` again. |
| A card stays "Stopped" | Click **Start** on the card, or run `npm start`. |
| The demo shows FAILED | Read the last step. The demo starts stopped services again by itself. Wait until all cards run, then click again. |
| No cards at all | The dashboard cannot reach Docker. Read `docker compose logs dashboard`. On Windows and macOS, restart Docker Desktop. |
| PowerShell says scripts are disabled when you use `npm` | Use `npm.cmd` in place of `npm`, or the full `docker compose` commands. |
| Analytics is already there before you want it | Run `npm run reset`, then `npm start`. |
| You made a mistake while speaking | Stay silent for 2 seconds and say the sentence again. Cut it later. |
