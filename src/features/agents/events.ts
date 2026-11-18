import { coreTerminal, type CoreTerminal } from "./model";
import type { CoreUpdate } from "./socket.server";

// Protocol generation 1: sequence filtering is done by the transport before this reducer.
export function applyCoreUpdate(terminals: Map<string, CoreTerminal>, update: CoreUpdate) {
  if ("terminals" in update) {
    const next = update.terminals.map((value) => coreTerminal.parse(value));
    terminals.clear();
    next.forEach((terminal) => terminals.set(terminal.address, terminal));
    return;
  }
  const { event } = update;
  if (event.type === "doc") return;
  const data =
    event.data && typeof event.data === "object" ? (event.data as Record<string, unknown>) : {};
  if (
    event.type === "created" ||
    event.type === "restarted" ||
    (event.type === "labels" && data.record)
  ) {
    const terminal = coreTerminal.parse(data.record || event.data);
    terminals.set(terminal.address, terminal);
    return;
  }
  if (!event.terminal) return;
  if (event.type === "removed") {
    terminals.delete(event.terminal);
    return;
  }
  const previous = terminals.get(event.terminal);
  if (!previous) return;
  let patch: Record<string, unknown>;
  switch (event.type) {
    case "status":
      patch = {
        status: data.status ?? null,
        records: data.records ?? {},
        reported: data.reported ?? previous.reported,
        status_ms: Date.now(),
      };
      break;
    case "turn":
      patch = { turn: data.turn };
      break; // data.state is the program's status, not terminal lifetime.
    case "finished":
      patch = {
        state: "finished",
        status: null,
        foreground: null,
        reason: data.reason,
        exit_code: data.exit_code,
      };
      break;
    case "lost":
      patch = {
        pid: null,
        status: null,
        foreground: null,
        reason: data.reason,
        exit_code: data.exit_code,
      };
      break;
    case "title":
      patch = { title: data.title };
      break;
    case "labels":
      patch = { labels: data.labels };
      break;
    case "foreground":
      patch = { foreground: event.data };
      break;
    default:
      return;
  }
  terminals.set(event.terminal, coreTerminal.parse({ ...previous, ...patch }));
}
