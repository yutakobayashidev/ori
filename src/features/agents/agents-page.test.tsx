import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { AgentsPage } from "./agents-page";
import { agentRow } from "./agents.fixtures";
import type { WorkspaceSearch } from "#/features/navigation/search";
const mocks = vi.hoisted(() => ({ open: vi.fn<() => Promise<{ ok: true }>>() }));
vi.mock("./server-functions", () => ({ openAgent: mocks.open }));
vi.mock("#/components/workspace-navigation", () => ({ WorkspaceNavigation: () => null }));
vi.mock("#/components/ui/sidebar", () => ({
  SidebarProvider: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("#/features/navigation/use-url-state", () => ({
  useUrlState: () => {
    const [search, setSearch] = useState<WorkspaceSearch>({});
    return [
      search,
      (patch: Partial<WorkspaceSearch>) => setSearch((previous) => ({ ...previous, ...patch })),
    ];
  },
}));
let source: EventTarget;
let closed: boolean;
beforeEach(() => {
  vi.clearAllMocks();
  closed = false;
  mocks.open.mockResolvedValue({ ok: true });
  vi.stubGlobal(
    "EventSource",
    class extends EventTarget {
      constructor() {
        super();
        // oxlint-disable-next-line typescript/no-this-alias -- Expose the fake transport to the test.
        source = this;
      }
      close() {
        closed = true;
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());
function publish() {
  void act(() =>
    source.dispatchEvent(
      new MessageEvent("snapshot", {
        data: JSON.stringify({
          agents: [agentRow("working", "worker"), agentRow("blocked", "approval")],
          updatedAt: Date.now(),
        }),
      }),
    ),
  );
}
it("expands without focusing and opens the selected session only on Enter", async () => {
  render(<AgentsPage />);
  publish();
  const needs = within(screen.getByRole("region", { name: "Needs you" })).getByRole("button");
  fireEvent.click(needs);
  expect(screen.getByRole("region", { name: "Agent timeline" })).toBeVisible();
  expect(mocks.open).not.toHaveBeenCalled();
  fireEvent.keyDown(needs, { key: "ArrowDown" });
  const worker = within(screen.getByRole("region", { name: "Working" })).getByRole("button");
  expect(worker).toHaveFocus();
  await act(async () => fireEvent.keyDown(worker, { key: "Enter" }));
  expect(mocks.open).toHaveBeenCalledWith({
    data: {
      terminal: agentRow("working", "worker").agent.address,
      key: agentRow("working", "worker").key,
    },
  });
});
it("keeps the last snapshot but disables focus during a disconnection", () => {
  const { unmount } = render(<AgentsPage />);
  publish();
  const needs = within(screen.getByRole("region", { name: "Needs you" })).getByRole("button");
  fireEvent.click(needs);
  void act(() =>
    source.dispatchEvent(
      new MessageEvent("unavailable", { data: JSON.stringify({ message: "Herdr disconnected" }) }),
    ),
  );
  expect(screen.getByRole("button", { name: "Open in Herdr" })).toBeDisabled();
  expect(screen.getByText("approval")).toBeVisible();
  fireEvent.keyDown(needs, { key: "Enter" });
  expect(mocks.open).not.toHaveBeenCalled();
  unmount();
  expect(closed).toBe(true);
});
it("filters agents without showing fabricated progress", () => {
  render(<AgentsPage />);
  publish();
  fireEvent.change(screen.getByRole("textbox", { name: "Search agents" }), {
    target: { value: "approval" },
  });
  expect(screen.queryByText("worker")).not.toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
});
