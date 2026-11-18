#!/usr/bin/env -S pnpm exec tsx
/// <reference types="node" />
// A report is an opaque herdr-core document, independent of Ori's task database.
import {
  agentReport,
  coreTerminal,
  reportTarget,
  sessionKey,
} from "../src/features/agents/model.ts";
import { herdrRequest } from "../src/features/agents/socket.server.ts";
import { z } from "zod";
if (process.argv.includes("--help")) {
  console.log(
    'Usage: pnpm exec tsx scripts/herdr-report.ts < report.json\nRun in the agent terminal (HC_TERMINAL_ID). Uses HC_SOCKET / ORI_HERDR_CORE_SOCKET or the standard hc socket.\nReport: {"task":"...","tasks":[{"title":"...","status":"working"}],"report":"...","waiting":{"who":"you","action":"..."},"links":[]}\nOmit waiting to clear it. Step statuses: pending, working, done.',
  );
  process.exit(0);
}
const terminal = process.env.HC_TERMINAL_ID;
if (!terminal)
  throw new Error("Run inside the agent's herdr-core terminal (HC_TERMINAL_ID is required).");
let raw = "";
for await (const chunk of process.stdin) {
  raw += chunk;
  if (raw.length > 100_000) throw new Error("Report too large");
}
const agent = coreTerminal.parse(await herdrRequest("terminal.get", { terminal }));
const report = agentReport.parse({
  ...JSON.parse(raw),
  session: sessionKey(agent),
  updatedAt: new Date().toISOString(),
});
const target = reportTarget(agent);
const previous = z
  .object({ version: z.number().int() })
  .parse(await herdrRequest("doc.get", target));
// A version conflict is surfaced to the author; do not overwrite a concurrent report.
await herdrRequest("doc.set", { ...target, version: previous.version, value: report });
console.log("Reported " + agent.address);
