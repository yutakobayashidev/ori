import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import {
  agentReport,
  agentTitle,
  coreTerminal,
  sessionKey,
  rowKey,
  reportTarget,
  timelineEntry,
  type CoreTerminal,
  type AgentRow,
  type AgentSnapshot,
} from "./model";
import { coreHello, herdrRequest, subscribeHerdr } from "./socket.server";
import { applyCoreUpdate } from "./events";
import { focusHerdrApp } from "./app.server";

function dashboardDirectory() {
  return resolve(process.env.ORI_HERDR_DATA_DIR || ".data/herdr-dashboard");
}
const savedRow = z.object({
  key: z.string(),
  fingerprint: z.string(),
  reportFingerprint: z.string(),
  observedAt: z.number(),
  timeline: z.array(timelineEntry),
});
export async function readAgentRow(
  agent: CoreTerminal,
  directory: string,
  source: string,
  rawReport: unknown = null,
): Promise<AgentRow> {
  const key = rowKey(agent, source);
  const historyPath = join(
    directory,
    "history",
    createHash("sha256").update(key).digest("hex") + ".json",
  );
  let saved: z.infer<typeof savedRow> | undefined;
  try {
    saved = savedRow.parse(JSON.parse(await readFile(historyPath, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      throw new Error("Could not read the agent timeline.");
  }
  let report: AgentRow["report"], reportError: string | undefined;
  if (rawReport !== null) {
    const parsed = agentReport.safeParse(rawReport);
    if (!parsed.success) reportError = "Could not read this agent's work report.";
    else if (parsed.data.session !== sessionKey(agent))
      reportError = "Report belongs to a previous program or session.";
    else report = parsed.data;
  }
  const now = Date.now();
  const fingerprint = JSON.stringify([
    agent.state,
    agent.status,
    agent.title,
    agent.records,
    agent.reason,
    agent.exit_code,
  ]);
  const reportFingerprint = JSON.stringify(report ?? null);
  const changed = saved?.fingerprint !== fingerprint;
  const timeline = [...(saved?.timeline ?? [])];
  const add = (kind: "state" | "report" | "plan", text: string, at = now) =>
    timeline.push({ id: randomUUID(), at, kind, text });
  if (changed)
    add(
      "state",
      `${saved ? "State" : "First observed"}: ${agent.state === "finished" ? "exited" : (agent.status?.state ?? "unknown")} · ${agent.status?.msg || agent.status?.title || agent.title || agent.name || agent.address}${agent.status?.progress != null ? ` (${agent.status.progress}%)` : ""}`,
    );
  if (report && saved?.reportFingerprint !== reportFingerprint) {
    add(
      "report",
      [
        report.task,
        report.waiting &&
          `${report.waiting.person || report.waiting.who}: ${report.waiting.action}`,
        report.report,
      ]
        .filter(Boolean)
        .join("\n"),
      Date.parse(report.updatedAt),
    );
    if (report.tasks.length)
      add(
        "plan",
        report.tasks.map((t) => `${t.status}: ${t.title}`).join("\n"),
        Date.parse(report.updatedAt),
      );
  }
  const observedAt = agent.status_ms ?? (changed ? now : (saved?.observedAt ?? now));
  const retained = timeline.slice(-200);
  if (changed || saved?.reportFingerprint !== reportFingerprint) {
    await mkdir(join(directory, "history"), { recursive: true, mode: 0o700 });
    const temporary = historyPath + "." + randomUUID() + ".tmp";
    await writeFile(
      temporary,
      JSON.stringify({ key, fingerprint, reportFingerprint, observedAt, timeline: retained }),
      { mode: 0o600 },
    );
    await rename(temporary, historyPath);
  }
  return { key, agent, report, reportError, observedAt, timeline: retained };
}
type Listener = (
  event: "snapshot" | "unavailable",
  data: AgentSnapshot | { message: string },
) => void;
export function createDashboardFeed() {
  const listeners = new Set<Listener>();
  let stop: (() => void) | undefined, retry: ReturnType<typeof setTimeout> | undefined;
  let generation = 0,
    latest: AgentSnapshot | undefined,
    failure: string | undefined;
  let queue: Promise<void> = Promise.resolve(),
    pending = 0;
  const emit = (event: Parameters<Listener>[0], data: Parameters<Listener>[1]) =>
    listeners.forEach((listener) => listener(event, data));
  function connect() {
    stop?.();
    const current = ++generation;
    const terminals = new Map<string, CoreTerminal>();
    function failed(error: Error) {
      if (current !== generation || !listeners.size) return;
      generation++;
      stop?.();
      failure = error.message;
      emit("unavailable", { message: failure });
      clearTimeout(retry);
      retry = setTimeout(connect, 3000);
    }
    try {
      stop = subscribeHerdr((update) => {
        if (current !== generation) return;
        applyCoreUpdate(terminals, update);
        // Size-only changes have no dashboard content. Keep other facts, including native records.
        if ("event" in update && update.event.type === "size") return;
        const snapshot = [...terminals.values()].filter(
          (terminal) =>
            terminal.reported || terminal.status || Object.keys(terminal.records).length,
        );
        if (pending >= 100) {
          failed(new Error("Dashboard fell behind. Reloading current core state."));
          return;
        }
        pending++;
        queue = queue
          .then(async () => {
            if (current !== generation || !listeners.size) return;
            const rows: AgentRow[] = [];
            for (const agent of snapshot) {
              let value: unknown = null,
                reportError: string | undefined;
              try {
                const result = z
                  .object({ value: z.unknown() })
                  .parse(await herdrRequest("doc.get", reportTarget(agent)));
                value = result.value;
              } catch {
                reportError = "Work report unavailable; showing native core status.";
              }
              const row = await readAgentRow(agent, dashboardDirectory(), update.coreId, value);
              if (reportError) row.reportError = reportError;
              rows.push(row);
            }
            if (current !== generation || !listeners.size) return;
            latest = { agents: rows, updatedAt: Date.now() };
            failure = undefined;
            emit("snapshot", latest);
          })
          .catch((error) =>
            failed(error instanceof Error ? error : new Error("Could not refresh the dashboard.")),
          )
          .finally(() => {
            pending--;
          });
      }, failed);
    } catch (error) {
      failed(error instanceof Error ? error : new Error("Could not connect to herdr-core."));
    }
  }
  return (listener: Listener) => {
    listeners.add(listener);
    if (latest) listener("snapshot", latest);
    if (failure) listener("unavailable", { message: failure });
    if (listeners.size === 1) connect();
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        generation++;
        stop?.();
        clearTimeout(retry);
        latest = undefined;
        failure = undefined;
      }
    };
  };
}
const feed = createDashboardFeed();
export function agentEvents(request: Request, authorized: () => boolean) {
  if (!authorized()) return new Response(null, { status: 401 });
  let cleanup = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      const send: Listener = (event, data) => {
        if (!closed)
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      const unsubscribe = feed(send);
      const timer = setInterval(() => {
        if (!authorized()) {
          cleanup();
          controller.close();
        } else if (!closed) controller.enqueue(encoder.encode(": heartbeat\n\n"));
      }, 15000);
      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        unsubscribe();
        request.signal.removeEventListener("abort", cleanup);
      };
      request.signal.addEventListener("abort", cleanup, { once: true });
      if (request.signal.aborted) cleanup();
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function focusAgent(input: { terminal: string; key: string }) {
  const hello = coreHello.parse(await herdrRequest("hello", { generation: 1 }));
  const agent = coreTerminal.parse(
    await herdrRequest("terminal.get", { terminal: input.terminal }),
  );
  if (rowKey(agent, hello.core.id) !== input.key)
    throw new Error("This terminal now contains a different program. Refresh before opening it.");
  if (agent.state !== "live") throw new Error("This program has exited.");
  await focusHerdrApp(agent.address);
  return { title: agentTitle({ key: input.key, agent, timeline: [], observedAt: Date.now() }) };
}
