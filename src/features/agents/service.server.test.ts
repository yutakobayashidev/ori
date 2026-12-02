// @vitest-environment node
import { createServer, type Socket } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { readAgentRow, focusAgent, createDashboardFeed, agentEvents } from "./service.server";
import { herdrRequest, subscribeHerdr, type CoreUpdate } from "./socket.server";
import { applyCoreUpdate } from "./events";
import { sessionKey, type AgentSnapshot, type CoreTerminal } from "./model";
import { agentRow } from "./agents.fixtures";
const app = vi.hoisted(() => ({ focus: vi.fn<(terminal: string) => Promise<void>>() }));
vi.mock("./app.server", () => ({ focusHerdrApp: app.focus }));
let directory: string, cleanup: (() => Promise<void>) | undefined;
const hello = {
  generation: 1,
  core: { id: "test-core", name: "test" },
  methods: ["events.subscribe", "terminal.get", "doc.get"],
};
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "ori-hc-"));
  vi.clearAllMocks();
  app.focus.mockResolvedValue();
});
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});
function reply(socket: Socket, id: string, result: unknown) {
  socket.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}
async function fakeServer(
  handler: (
    request: { jsonrpc: string; id: string; method: string; params: Record<string, unknown> },
    socket: Socket,
  ) => void,
) {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.setEncoding("utf8");
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (let end; (end = buffer.indexOf("\n")) >= 0;) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        const request = JSON.parse(line);
        handler(request, socket);
      }
    });
  });
  const path = join(directory, "test.sock");
  await new Promise<void>((resolve) => server.listen(path, resolve));
  vi.stubEnv("ORI_HERDR_CORE_SOCKET", path);
  vi.stubEnv("ORI_HERDR_DATA_DIR", directory);
  cleanup = () =>
    new Promise<void>((resolve) => {
      sockets.forEach((socket) => socket.destroy());
      server.close(() => resolve());
    });
}
it("persists native messages without duplicating unchanged snapshots", async () => {
  const { agent } = agentRow();
  const first = await readAgentRow(agent, directory, "test-core");
  expect((await readAgentRow(agent, directory, "test-core")).timeline).toEqual(first.timeline);
  const blocked = {
    ...agent,
    status: { state: "blocked", msg: "Approve query", title: "Query", app: "codex" },
  };
  const next = await readAgentRow(blocked, directory, "test-core");
  expect(next.timeline.map((entry) => entry.text)).toEqual([
    "First observed: working · Fix dashboard query",
    "State: blocked · Approve query",
  ]);
});
it("rejects reports for previous programs and records current documents", async () => {
  const row = agentRow();
  const report = {
    session: "previous",
    updatedAt: "2026-11-18T00:00:00Z",
    task: "Query",
    report: "Ready",
  };
  const old = await readAgentRow(row.agent, directory, "test-core", report);
  expect(old.report).toBeUndefined();
  expect(old.reportError).toContain("previous program");
  const current = await readAgentRow(row.agent, directory, "test-core", {
    ...report,
    session: sessionKey(row.agent),
  });
  expect(current.report?.task).toBe("Query");
  expect(current.timeline.at(-1)?.at).toBe(Date.parse(report.updatedAt));
});
it("does not focus a replacement program or the same address on a different core", async () => {
  await fakeServer((request, socket) =>
    reply(
      socket,
      request.id,
      request.method === "hello"
        ? { ...hello, core: { id: "another-core", name: "other" } }
        : agentRow().agent,
    ),
  );
  await expect(
    focusAgent({ terminal: agentRow().agent.address, key: agentRow().key }),
  ).rejects.toThrow("different program");
  expect(app.focus).not.toHaveBeenCalled();
});
it("uses herdr-app focus with a verified terminal address, without sending program input", async () => {
  const row = agentRow();
  const methods: string[] = [];
  await fakeServer((request, socket) => {
    methods.push(request.method);
    reply(socket, request.id, request.method === "hello" ? hello : row.agent);
  });
  await focusAgent({ terminal: row.agent.address, key: row.key });
  expect(methods).toEqual(["hello", "terminal.get"]);
  expect(app.focus).toHaveBeenCalledWith(row.agent.address);
});
it("sends JSON-RPC 2.0 and surfaces protocol errors", async () => {
  const requests: unknown[] = [];
  await fakeServer((request, socket) => {
    requests.push(request);
    socket.end(
      JSON.stringify({
        jsonrpc: "2.0",
        id: request.id,
        error: { code: -32000, message: "No terminal", data: { kind: "not_found" } },
      }) + "\n",
    );
  });
  await expect(herdrRequest("terminal.get", { terminal: "missing" })).rejects.toThrow(
    "No terminal",
  );
  expect(requests).toEqual([
    expect.objectContaining({
      jsonrpc: "2.0",
      method: "terminal.get",
      params: { terminal: "missing" },
    }),
  ]);
});
it("boots from the subscribe snapshot and applies ordered native status notifications", async () => {
  let subscriber: Socket | undefined;
  const methods: string[] = [];
  await fakeServer((request, socket) => {
    methods.push(request.method);
    if (request.method === "hello") reply(socket, request.id, hello);
    else if (request.method === "events.subscribe") {
      subscriber = socket;
      reply(socket, request.id, { seq: 10, terminals: [agentRow().agent] });
    } else reply(socket, request.id, { value: null, version: 0 });
  });
  const snapshots: AgentSnapshot[] = [];
  const unsubscribe = createDashboardFeed()((event, data) => {
    if (event === "snapshot") snapshots.push(data as AgentSnapshot);
  });
  try {
    await vi.waitFor(() => expect(snapshots).toHaveLength(1));
    expect(methods.slice(0, 2)).toEqual(["hello", "events.subscribe"]);
    subscriber?.write(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "event",
        params: {
          seq: 11,
          type: "status",
          terminal: agentRow().agent.address,
          data: {
            status: { state: "blocked", msg: "Permission needed", progress: 35 },
            reported: true,
            records: {},
          },
        },
      }) + "\n",
    );
    await vi.waitFor(() =>
      expect(snapshots.at(-1)?.agents[0]?.agent.status?.msg).toBe("Permission needed"),
    );
    expect(snapshots.at(-1)?.agents[0]?.agent.status?.progress).toBe(35);
    expect(snapshots.at(-1)?.agents[0]?.timeline).toHaveLength(2);
    expect(methods).not.toContain("terminal.list");
  } finally {
    unsubscribe();
  }
});
it("replaces state on missed and ignores buffered events older than that snapshot", async () => {
  let subscriber: Socket | undefined;
  const updates: CoreUpdate[] = [];
  await fakeServer((request, socket) => {
    if (request.method === "hello") reply(socket, request.id, hello);
    else {
      subscriber = socket;
      reply(socket, request.id, { seq: 4, terminals: [agentRow().agent] });
    }
  });
  const errors: Error[] = [];
  const stop = subscribeHerdr(
    (update) => updates.push(update),
    (error) => errors.push(error),
  );
  try {
    await vi.waitFor(() => expect(updates).toHaveLength(1));
    subscriber?.write(
      [
        { method: "missed", params: { seq: 8, terminals: [agentRow("done").agent] } },
        {
          method: "event",
          params: { seq: 7, type: "removed", terminal: agentRow().agent.address, data: {} },
        },
        {
          method: "event",
          params: {
            seq: 9,
            type: "title",
            terminal: agentRow().agent.address,
            data: { title: "Current" },
          },
        },
      ]
        .map((message) => JSON.stringify({ jsonrpc: "2.0", ...message }))
        .join("\n") + "\n",
    );
    await vi.waitFor(() => expect(updates).toHaveLength(3));
    const terminals = new Map<string, CoreTerminal>();
    updates.forEach((update) => applyCoreUpdate(terminals, update));
    expect(terminals.get(agentRow().agent.address)?.status?.state).toBe("done");
    expect(terminals.get(agentRow().agent.address)?.title).toBe("Current");
    expect(errors).toEqual([]);
  } finally {
    stop();
  }
});
it("reconnects using a new snapshot even when the core sequence restarts", async () => {
  let subscriber: Socket | undefined,
    subscriptions = 0;
  await fakeServer((request, socket) => {
    if (request.method === "hello") reply(socket, request.id, hello);
    else if (request.method === "events.subscribe") {
      subscriptions++;
      subscriber = socket;
      reply(socket, request.id, {
        seq: subscriptions === 1 ? 100 : 1,
        terminals: [agentRow(subscriptions === 1 ? "working" : "done").agent],
      });
    } else reply(socket, request.id, { value: null, version: 0 });
  });
  const snapshots: AgentSnapshot[] = [];
  const unsubscribe = createDashboardFeed()((event, data) => {
    if (event === "snapshot") snapshots.push(data as AgentSnapshot);
  });
  try {
    await vi.waitFor(() => expect(snapshots).toHaveLength(1));
    subscriber?.end();
    await vi.waitFor(() => expect(snapshots.at(-1)?.agents[0]?.agent.status?.state).toBe("done"), {
      timeout: 4500,
    });
    expect(subscriptions).toBe(2);
  } finally {
    unsubscribe();
  }
});
it("distinguishes turn status from terminal lifetime and removes closed terminals", () => {
  const terminal = agentRow().agent;
  const terminals = new Map([[terminal.address, terminal]]);
  applyCoreUpdate(terminals, {
    coreId: "test-core",
    event: { seq: 1, type: "turn", terminal: terminal.address, data: { turn: 4, state: "done" } },
  });
  expect(terminals.get(terminal.address)?.state).toBe("live");
  expect(terminals.get(terminal.address)?.turn).toBe(4);
  applyCoreUpdate(terminals, {
    coreId: "test-core",
    event: { seq: 2, type: "removed", terminal: terminal.address, data: {} },
  });
  expect(terminals.size).toBe(0);
});
it("denies unauthenticated streams without touching core", () => {
  expect(
    agentEvents(new Request("https://ori.invalid/api/agents/events"), () => false).status,
  ).toBe(401);
});
