import { test, expect } from "../fixtures";
import { agentRow } from "../../src/features/agents/agents.fixtures";

test("agent dashboard shows reports and preserves navigation at narrow widths", async ({
  page,
}, testInfo) => {
  const row = agentRow("blocked", "query-fix");
  row.report = {
    session: row.key,
    updatedAt: new Date().toISOString(),
    task: "Fix the dashboard query",
    waiting: { who: "you", action: "Approve the proposed query" },
    tasks: [
      { title: "Reproduce the issue", status: "done" },
      { title: "Correct the query", status: "working" },
      { title: "Run regression tests", status: "pending" },
    ],
    report: "The query selects the last sample rather than the maximum.",
    links: [],
  };
  row.observedAt = Date.now();
  row.timeline = row.timeline.map((entry) => ({ ...entry, at: Date.now() }));
  const snapshot = {
    agents: [row, agentRow("working", "build-check"), agentRow("done", "release-notes")],
    updatedAt: Date.now(),
  };
  await page.addInitScript((data) => {
    class DashboardEvents extends EventTarget {
      onerror = null;
      constructor(url: string | URL) {
        super();
        if (String(url) !== "/api/agents/events") return;
        setTimeout(
          () => this.dispatchEvent(new MessageEvent("snapshot", { data: JSON.stringify(data) })),
          100,
        );
      }
      close() {}
    }
    Object.defineProperty(window, "EventSource", { value: DashboardEvents });
  }, snapshot);
  await page.goto("/agents");
  await expect(page.getByRole("heading", { name: "Agent board" })).toBeVisible();
  const approval = page.getByRole("button", { name: /query-fix/ });
  await approval.click();
  await expect(
    page.getByText("The query selects the last sample rather than the maximum."),
  ).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await expect(page.getByRole("region", { name: "Agent timeline" })).toBeVisible();
  await expect(page).toHaveURL(/agent=/);
  await page.screenshot({ path: testInfo.outputPath("agent-dashboard.png"), fullPage: true });
  for (const width of [320, 375, 414, 768]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await expect(page.getByRole("button", { name: "Open in Herdr" })).toBeVisible();
  }
  await approval.click();
  await expect(page.getByRole("region", { name: "Agent timeline" })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("region", { name: "Agent timeline" })).toBeVisible();
});
