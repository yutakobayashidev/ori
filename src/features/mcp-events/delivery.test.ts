// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  mcp: vi.fn<() => Promise<{ attempted: number; delivered: number }>>(),
  muse: vi.fn<() => Promise<{ attempted: number; delivered: number }>>(),
}));
vi.mock("../storage/database.server", () => ({ getDatabase: () => ({}) }));
vi.mock("./events.server", () => ({ deliverMcpEvents: mocks.mcp }));
vi.mock("./muse-link.server", () => ({ deliverMuseLinkEvents: mocks.muse }));
import { startEventDelivery } from "./delivery.server";

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.mcp.mockResolvedValue({ attempted: 0, delivered: 0 });
  mocks.muse.mockResolvedValue({ attempted: 0, delivered: 0 });
  log = vi.spyOn(globalThis.console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("delivers at once and on every interval until stopped", async () => {
  const stop = startEventDelivery(5000);
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.mcp).toHaveBeenCalledTimes(1);
  expect(mocks.muse).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(5000);
  expect(mocks.mcp).toHaveBeenCalledTimes(2);
  await stop();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(mocks.mcp).toHaveBeenCalledTimes(2);
});

it("keeps one queue running when the other fails and logs no error detail", async () => {
  mocks.muse.mockRejectedValue(new Error("secret-token"));
  mocks.mcp.mockResolvedValue({ attempted: 2, delivered: 1 });
  const stop = startEventDelivery(5000);
  await vi.advanceTimersByTimeAsync(5000);
  expect(mocks.mcp).toHaveBeenCalledTimes(2);
  expect(log).toHaveBeenCalledWith(
    JSON.stringify({ event: "mcp-event-delivery", attempted: 2, delivered: 1 }),
  );
  expect(log).toHaveBeenCalledWith("muse-link-delivery failed; queued events will be retried.");
  expect(JSON.stringify(log.mock.calls)).not.toContain("secret-token");
  await stop();
});

it("does not overlap runs and replaces a loop left by a module reload", async () => {
  let finish = () => {};
  mocks.mcp.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ attempted: 0, delivered: 0 });
      }),
  );
  const first = startEventDelivery(5000);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(mocks.mcp).toHaveBeenCalledTimes(1);
  finish();
  mocks.mcp.mockResolvedValue({ attempted: 0, delivered: 0 });
  const second = startEventDelivery(5000);
  await vi.advanceTimersByTimeAsync(5000);
  expect(mocks.mcp).toHaveBeenCalledTimes(3);
  await first();
  await second();
});
