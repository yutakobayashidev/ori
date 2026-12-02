import { expect, it } from "vite-plus/test";
import { agentReport, lane, orderedAgents, sessionKey, rowKey } from "./model";
import { agentRow } from "./agents.fixtures";
it("places blocked and error states ahead of completed work", () => {
  const rows = [
    agentRow("idle"),
    agentRow("working"),
    agentRow("done"),
    agentRow("blocked"),
    agentRow("error"),
  ];
  expect(orderedAgents(rows).map(lane)).toEqual(["needs-you", "error", "done", "working", "idle"]);
});
it("prioritizes a native blocked state over a report waiting on others", () => {
  const row = agentRow("blocked");
  row.report = agentReport.parse({
    session: sessionKey(row.agent),
    updatedAt: "2026-11-18T00:00:00Z",
    task: "Fix query",
    waiting: { who: "others", action: "Review PR" },
  });
  expect(lane(row)).toBe("needs-you");
});
it("distinguishes terminal exit from done and preserves unknown program states", () => {
  const row = agentRow("done");
  row.agent.state = "finished";
  expect(lane(row)).toBe("finished");
  expect(lane(agentRow("unknown"))).toBe("unknown");
});
it("separates replacement programs, native sessions, cores and remote addresses", () => {
  const { agent } = agentRow();
  expect(sessionKey({ ...agent, pid: 999 })).not.toBe(sessionKey(agent));
  expect(sessionKey({ ...agent, labels: { "dsh.session": "new" } })).not.toBe(sessionKey(agent));
  expect(rowKey(agent, "another-core")).not.toBe(rowKey(agent, "test-core"));
  expect(rowKey({ ...agent, address: "remote/" + agent.address }, "test-core")).not.toBe(
    rowKey(agent, "test-core"),
  );
});
it("rejects executable report links", () => {
  expect(
    agentReport.safeParse({
      session: "test",
      updatedAt: "2026-11-18T00:00:00Z",
      task: "test",
      links: [{ label: "Open", url: "javascript:alert(1)" }],
    }).success,
  ).toBe(false);
});
