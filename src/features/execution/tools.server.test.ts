// @vitest-environment node
import { beforeEach, expect, it, vi } from "vite-plus/test";
import { createExecutionTools } from "./tools.server";
const mocks = vi.hoisted(() => ({
  valid: vi.fn<() => Promise<boolean>>(),
  run: vi.fn<() => Promise<{ activityId: string }>>(),
  execute: vi.fn<(name: string, input: unknown) => Promise<{ ok: true }>>(),
}));
vi.mock("./service.server", () => ({
  executionScopeIsValid: mocks.valid,
  getExecutionRun: mocks.run,
}));
vi.mock("../mcp/workspace-tools.server", () => ({
  createWorkspaceTools: () => ({
    definitions: ["get_activity_context", "update_activity_progress", "update_activity"].map(
      (name) => ({ name }),
    ),
    execute: mocks.execute,
  }),
}));
beforeEach(() => {
  mocks.valid.mockReset().mockResolvedValue(true);
  mocks.run.mockReset().mockResolvedValue({ activityId: "review" });
  mocks.execute.mockReset().mockResolvedValue({ ok: true });
});

it("rejects progress updates for another activity before reaching the workspace service", async () => {
  const tools = await createExecutionTools("run", "proof");
  expect(await tools?.execute("update_activity_progress", { id: "other" })).toMatchObject({
    ok: false,
    error: { code: "activity-out-of-scope" },
  });
  expect(mocks.execute).not.toHaveBeenCalled();
  expect(await tools?.execute("update_activity_progress", { id: "review" })).toEqual({ ok: true });
  expect(mocks.execute).toHaveBeenCalledExactlyOnceWith("update_activity_progress", {
    id: "review",
  });
});

it("does not expose owner-only edits and revokes calls when the execution ends", async () => {
  const tools = await createExecutionTools("run", "proof");
  expect(tools?.definitions.map((tool) => tool.name)).not.toContain("update_activity");
  expect(await tools?.execute("update_activity", { id: "review" })).toMatchObject({ ok: false });
  mocks.valid.mockResolvedValue(false);
  expect(await tools?.execute("get_activity_context", {})).toMatchObject({
    ok: false,
    error: { code: "execution-unavailable" },
  });
  expect(mocks.execute).not.toHaveBeenCalled();
});
