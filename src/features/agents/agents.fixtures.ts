import { coreTerminal, rowKey, type AgentRow } from "./model";
export function agentRow(
  status: "working" | "blocked" | "done" | "idle" | "unknown" | "error" = "working",
  name = "query-fix",
): AgentRow {
  const agent = coreTerminal.parse({
    address: "t-" + name,
    created_ms: 1780000000000,
    pid: 123,
    argv: ["codex"],
    state: "live",
    reported: true,
    name,
    status: { state: status, app: "codex", title: "Fix dashboard query" },
    title: "Fix dashboard query",
    cwd: "/repo",
  });
  return {
    key: rowKey(agent, "test-core"),
    agent,
    timeline: [
      { id: "first", at: 1780000000000, kind: "state", text: "First observed: " + status },
    ],
    observedAt: 1780000000000,
  };
}
