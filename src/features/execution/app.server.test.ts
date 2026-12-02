// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { openDatabase, type AppDatabase } from "../storage/database.server";
import {
  getActivityContext,
  publishActivities,
  updateActivityUser,
} from "../activities/repository.server";
import { loadExecutionApp, callExecutionAppTool } from "./app.server";
import { executionRun } from "./model";

const mocks = vi.hoisted(() => ({
  run: vi.fn<(...args: unknown[]) => unknown>(),
}));
vi.mock("./service.server", () => ({
  getExecutionRun: mocks.run,
}));
vi.mock("../storage/database.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../storage/database.server")>()),
  getDatabase: () => database,
}));
let database: AppDatabase;
const runId = "999c7e78-e984-4ef9-9250-773076e56cd4";
const appInput = { id: runId, toolCallId: "call-one" };
beforeEach(() => {
  database = openDatabase(":memory:");
  publishActivities(
    {
      requestId: "seed",
      expectedRevision: 0,
      activities: [
        { id: "task", kind: "task", title: "Read report", nextAction: "Read", sources: [] },
        {
          id: "review",
          kind: "task",
          title: "Review Aoki's request",
          nextAction: "Read the request",
          sources: [
            {
              id: "source",
              kind: "message",
              provider: "beeper",
              targetId: "um790",
              accountId: "work",
              chatId: "chat",
              messageId: "message",
              observedAt: "2026-10-09T00:00:00Z",
              excerpt: "Can you review this?",
            },
          ],
        },
      ],
    },
    database,
  );
  mocks.run.mockReset().mockReturnValue(
    executionRun.parse({
      id: runId,
      activityId: "review",
      status: "review",
      createdAt: 1,
      updatedAt: 2,
      messages: [],
      toolCalls: [
        {
          id: "call-one",
          name: "get_activity_context",
          arguments: {},
          status: "completed",
          result: {
            structuredContent: getActivityContext({ activityIds: ["review"] }, database),
            _meta: { ui: { resourceUri: "ui://personal-workspace/app-v1.html" } },
          },
        },
      ],
    }),
  );
});
afterEach(() => database.$client.close());

it.each(["get_activity_context", "update_activity_progress"])(
  "reopens a persisted %s app after execution ends with current owner edits",
  async (name) => {
    const run = executionRun.parse(await mocks.run());
    mocks.run.mockReturnValue({
      ...run,
      toolCalls: run.toolCalls.map((call) => ({ ...call, name })),
    });
    updateActivityUser(
      {
        requestId: "owner",
        expectedRevision: 1,
        id: "review",
        overrides: { title: "Latest edit" },
      },
      database,
    );
    const app = await loadExecutionApp(appInput);
    expect(app.resourceUri).toBe("ui://personal-workspace/app-v1.html");
    expect(app.html).toContain("html");
    expect(app.result.structuredContent.activities[0]?.effective).toMatchObject({
      title: "Latest edit",
    });
  },
);
it("lets the embedded card edit its task as the user and rejects another activity", async () => {
  const result = await callExecutionAppTool({
    ...appInput,
    name: "update_activity",
    arguments: {
      id: "review",
      requestId: "app-edit",
      expectedRevision: 1,
      state: "waiting",
      overrides: { title: "Edited in card" },
    },
  });
  expect(result.isError).toBe(false);
  expect(getActivityContext({ activityIds: ["review"] }, database).activities[0]).toMatchObject({
    userState: "waiting",
    effective: { title: "Edited in card" },
  });
  expect(
    await callExecutionAppTool({
      ...appInput,
      name: "update_activity",
      arguments: { id: "task", requestId: "escape", expectedRevision: 2, state: "completed" },
    }),
  ).toMatchObject({ isError: true });
  expect(
    await callExecutionAppTool({
      ...appInput,
      name: "get_activity_context",
      arguments: { activityIds: ["task"] },
    }),
  ).toMatchObject({ isError: true });
});
it("rejects fabricated or untrusted app instances", async () => {
  await expect(loadExecutionApp({ ...appInput, toolCallId: "missing" })).rejects.toThrow(
    "unavailable",
  );
  mocks.run.mockReturnValue({
    activityId: "review",
    toolCalls: [
      {
        id: "call-one",
        name: "get_activity_context",
        status: "completed",
        result: { _meta: { ui: { resourceUri: "https://untrusted.invalid" } } },
      },
    ],
  });
  await expect(loadExecutionApp(appInput)).rejects.toThrow("unavailable");
});

it("restores a saved card by its bundled resource contract regardless of the tool name", async () => {
  const run = executionRun.parse(await mocks.run());
  mocks.run.mockReturnValue({
    ...run,
    toolCalls: run.toolCalls.map((call) => ({ ...call, name: "saved_tool_name" })),
  });
  const app = await loadExecutionApp(appInput);
  expect(app.result.structuredContent.activities.map((activity) => activity.id)).toEqual([
    "review",
  ]);
  expect(app.arguments).toEqual({ activityIds: ["review"] });
});
