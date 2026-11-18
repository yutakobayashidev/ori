import { createConnection } from "node:net";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

export function socketPath() {
  const explicit = process.env.ORI_HERDR_CORE_SOCKET || process.env.HC_SOCKET;
  if (explicit) return explicit;
  const session = process.env.HC_SESSION || "default";
  if (!/^[a-zA-Z0-9_-]+$/.test(session))
    throw new Error("Invalid HC_SESSION; set ORI_HERDR_CORE_SOCKET explicitly.");
  if (process.platform === "win32")
    throw new Error("Set ORI_HERDR_CORE_SOCKET to the core's named pipe.");
  const runtime = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.()}`;
  if (existsSync(runtime)) return join(runtime, "herdr-core", session + ".sock");
  return join(
    process.env.XDG_STATE_HOME || join(homedir(), ".local/state"),
    "herdr-core",
    session,
    session + ".sock",
  );
}
export function herdrRequest(
  method: "hello" | "terminal.list" | "terminal.get" | "doc.get" | "doc.set",
  params: Record<string, unknown> = {},
  path = socketPath(),
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const socket = createConnection(path);
    socket.setEncoding("utf8");
    let buffer = "";
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("herdr-core did not respond within 5 seconds."));
    }, 5000);
    const finish = () => {
      clearTimeout(timer);
      socket.destroy();
    };
    socket.on("connect", () =>
      socket.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"),
    );
    socket.on("error", () => {
      finish();
      reject(
        new Error("Could not connect to herdr-core. Check HC_SOCKET or ORI_HERDR_CORE_SOCKET."),
      );
    });
    socket.on("end", () => {
      finish();
      reject(new Error("herdr-core disconnected before replying."));
    });
    socket.on("data", (chunk) => {
      buffer += chunk;
      if (buffer.length > 4_000_000) {
        finish();
        reject(new Error("herdr-core response is too large."));
        return;
      }
      for (let end; (end = buffer.indexOf("\n")) >= 0;) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        try {
          const response = JSON.parse(line);
          if (response.id !== id) continue;
          finish();
          if (response.error)
            reject(new Error(response.error.message || "herdr-core rejected the request."));
          else resolve(response.result);
          return;
        } catch {
          finish();
          reject(new Error("Invalid herdr-core response."));
          return;
        }
      }
    });
  });
}
export const coreHello = z.object({
  generation: z.literal(1),
  core: z.object({ id: z.string(), name: z.string() }),
  methods: z.array(z.string()),
});
const subscription = z.object({
  seq: z.number().int().nonnegative(),
  terminals: z.array(z.unknown()),
});
export type CoreUpdate =
  | { coreId: string; terminals: unknown[]; reset: boolean }
  | { coreId: string; event: { seq: number; type: string; terminal?: string; data: unknown } };
export function subscribeHerdr(
  onChange: (update: CoreUpdate) => void,
  onError: (error: Error) => void,
  path = socketPath(),
) {
  const socket = createConnection(path);
  socket.setEncoding("utf8");
  let buffer = "",
    closed = false,
    coreId = "",
    seq = -1;
  let timer: ReturnType<typeof setTimeout>;
  function arm(ms: number) {
    clearTimeout(timer);
    timer = setTimeout(() => fail("herdr-core stream timed out. Reconnecting…"), ms);
  }
  function fail(message: string) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    socket.destroy();
    onError(new Error(message));
  }
  arm(5000);
  socket.on("connect", () =>
    socket.write(
      JSON.stringify({ jsonrpc: "2.0", id: "hello", method: "hello", params: { generation: 1 } }) +
        "\n",
    ),
  );
  socket.on("data", (chunk) => {
    buffer += chunk;
    if (buffer.length > 4_000_000) return fail("herdr-core event is too large.");
    for (let end; (end = buffer.indexOf("\n")) >= 0;) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      try {
        const message = JSON.parse(line);
        if (message.error) return fail(message.error.message || "herdr-core subscription failed.");
        if (message.id === "hello") {
          const hello = coreHello.parse(message.result);
          coreId = hello.core.id;
          if (!hello.methods.includes("events.subscribe"))
            return fail("This core does not support event subscriptions.");
          socket.write(
            JSON.stringify({
              jsonrpc: "2.0",
              id: "dashboard",
              method: "events.subscribe",
              params: {},
            }) + "\n",
          );
        } else if (message.id === "dashboard" || message.method === "missed") {
          const snapshot = subscription.parse(
            message.method === "missed" ? message.params : message.result,
          );
          seq = snapshot.seq;
          onChange({ coreId, terminals: snapshot.terminals, reset: message.method === "missed" });
        } else if (message.method === "event") {
          const event = z
            .object({
              seq: z.number().int(),
              type: z.string(),
              terminal: z.string().optional(),
              data: z.unknown(),
            })
            .parse(message.params);
          if (event.seq > seq) {
            seq = event.seq;
            onChange({ coreId, event });
          }
        }
        arm(45000);
      } catch {
        return fail("Invalid herdr-core event stream.");
      }
    }
  });
  socket.on("error", () => fail("Could not connect to herdr-core."));
  socket.on("end", () => fail("herdr-core disconnected. Reconnecting…"));
  return () => {
    closed = true;
    clearTimeout(timer);
    socket.destroy();
  };
}
