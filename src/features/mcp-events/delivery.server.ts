import { getDatabase } from "../storage/database.server";
import { deliverMcpEvents } from "./events.server";
import { deliverMuseLinkEvents } from "./muse-link.server";

// Vite can reload server modules without restarting the process.
const state = globalThis as typeof globalThis & { oriEventDelivery?: () => Promise<void> };

function log(line: string) {
  // oxlint-disable-next-line no-console -- Server-side diagnostics use stderr, never a response.
  console.error(line);
}

/** Poll both outboxes from the server process. Returns a function that stops the loop. */
export function startEventDelivery(intervalMs = 5_000) {
  void state.oriEventDelivery?.();
  const abort = new AbortController();
  let running: Promise<void> | undefined;
  async function deliver() {
    const database = getDatabase();
    const results = await Promise.allSettled([
      deliverMcpEvents(database, { signal: abort.signal }),
      deliverMuseLinkEvents(database, { signal: abort.signal }),
    ]);
    for (const [index, result] of results.entries()) {
      const event = index === 0 ? "mcp-event-delivery" : "muse-link-delivery";
      // Fixed text and counts only: errors can contain callback URLs or credentials.
      if (result.status === "rejected") log(`${event} failed; queued events will be retried.`);
      else if (result.value.attempted) log(JSON.stringify({ event, ...result.value }));
    }
  }
  function tick() {
    if (abort.signal.aborted || running) return;
    running = deliver()
      .catch(() => log("Event delivery failed; queued events will be retried."))
      .finally(() => {
        running = undefined;
      });
  }
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  tick();
  const stop = async () => {
    abort.abort();
    clearInterval(timer);
    if (state.oriEventDelivery === stop) delete state.oriEventDelivery;
    await running;
  };
  state.oriEventDelivery = stop;
  return stop;
}
