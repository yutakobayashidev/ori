import { z } from "zod";

export const programStatus = z.object({
  state: z.string(),
  app: z.string().default(""),
  title: z.string().default(""),
  msg: z.string().default(""),
  kind: z.string().nullish(),
  progress: z.number().nullish(),
});
export const coreTerminal = z.object({
  address: z.string().min(1),
  created_ms: z.number(),
  pid: z.number().nullish(),
  argv: z.array(z.string()),
  cwd: z.string(),
  name: z.string().nullish(),
  state: z.enum(["live", "finished"]),
  title: z.string().default(""),
  labels: z.record(z.string(), z.string()).default({}),
  status: programStatus.nullish(),
  status_ms: z.number().nullish(),
  records: z.record(z.string(), programStatus).default({}),
  reported: z.boolean().default(false),
  turn: z.number().default(0),
  reason: z.string().nullish(),
  exit_code: z.number().nullish(),
  foreground: z.object({ cwd: z.string().nullish() }).nullish(),
});
export type CoreTerminal = z.infer<typeof coreTerminal>;
export const agentReport = z.object({
  session: z.string().min(1),
  updatedAt: z.string().datetime(),
  task: z.string().max(1000),
  waiting: z
    .object({
      who: z.enum(["you", "others"]),
      action: z.string().min(1).max(1000),
      person: z.string().max(200).optional(),
    })
    .optional(),
  tasks: z
    .array(
      z.object({
        title: z.string().min(1).max(500),
        status: z.enum(["pending", "working", "done"]),
      }),
    )
    .max(100)
    .default([]),
  report: z.string().max(8000).optional(),
  links: z
    .array(
      z.object({
        label: z.string().max(200),
        url: z.url().refine((url) => /^https?:\/\//.test(url)),
      }),
    )
    .max(20)
    .default([]),
});
export type AgentReport = z.infer<typeof agentReport>;
export const timelineEntry = z.object({
  id: z.string(),
  at: z.number(),
  text: z.string(),
  kind: z.enum(["state", "report", "plan"]),
});
export type TimelineEntry = z.infer<typeof timelineEntry>;
export type AgentRow = {
  key: string;
  agent: CoreTerminal;
  report?: AgentReport;
  timeline: TimelineEntry[];
  observedAt: number;
  reportError?: string;
};
export type AgentSnapshot = { agents: AgentRow[]; updatedAt: number };
export const lanes = [
  { id: "needs-you", label: "Needs you", color: "text-vital-yellow" },
  { id: "error", label: "Error", color: "text-destructive" },
  { id: "waiting", label: "Waiting on others", color: "text-vital-purple" },
  { id: "done", label: "Done", color: "text-success" },
  { id: "working", label: "Working", color: "text-vital-blue" },
  { id: "idle", label: "Idle", color: "text-muted-foreground" },
  { id: "finished", label: "Exited", color: "text-muted-foreground" },
  { id: "unknown", label: "Unknown", color: "text-muted-foreground" },
] as const;
// A terminal survives core restarts; a replacement program must not inherit its report.
// Session labels further distinguish applications (such as dsh) that expose native identity.
export function sessionKey(agent: CoreTerminal) {
  return JSON.stringify([
    agent.address.split("/").at(-1),
    agent.created_ms,
    agent.pid ?? null,
    agent.argv,
    Object.entries(agent.labels)
      .filter(([name]) => name.endsWith(".session"))
      .sort(([a], [b]) => a.localeCompare(b)),
  ]);
}
export function rowKey(agent: CoreTerminal, coreId: string) {
  return JSON.stringify([
    coreId,
    agent.address,
    agent.created_ms,
    agent.pid ?? null,
    Object.entries(agent.labels)
      .filter(([name]) => name.endsWith(".session"))
      .sort(([a], [b]) => a.localeCompare(b)),
  ]);
}
export function lane(row: AgentRow): (typeof lanes)[number]["id"] {
  if (row.agent.state === "finished") return "finished";
  if (row.agent.status?.state === "blocked") return "needs-you";
  if (row.agent.status?.state === "error") return "error";
  if (row.report?.waiting?.who === "you") return "needs-you";
  if (row.report?.waiting?.who === "others") return "waiting";
  const state = row.agent.status?.state;
  return state === "done" || state === "working" || state === "idle" ? state : "unknown";
}
export function orderedAgents(rows: AgentRow[]) {
  return [...rows].sort(
    (a, b) =>
      lanes.findIndex((l) => l.id === lane(a)) - lanes.findIndex((l) => l.id === lane(b)) ||
      a.observedAt - b.observedAt ||
      a.key.localeCompare(b.key),
  );
}
export function agentTitle(row: AgentRow) {
  return (
    row.report?.task ||
    row.agent.status?.title ||
    row.agent.title ||
    row.agent.name ||
    row.agent.address
  );
}
export function reportTarget(agent: CoreTerminal) {
  const parts = agent.address.split("/");
  const terminal = parts.pop() ?? "";
  return { name: `ori-report-${terminal}`, ...(parts.length ? { on: parts.join("/") } : {}) };
}
