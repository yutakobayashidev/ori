// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { openDatabase, type AppDatabase } from "../storage/database.server";
import { museLinkOutbox } from "../storage/schema";
import { enqueueActivityEvent } from "./events.server";
import { deliverMuseLinkEvents, type MuseLinkSender } from "./muse-link.server";

let database: AppDatabase;
let directory: string;
const now = Date.parse("2026-12-02T12:00:00Z");
const url = "http://127.0.0.1:8788/v1/messages";
const activity = {
  activityId: "task-1",
  kind: "task" as const,
  title: "Review document",
  nextAction: "Read the proposed changes",
  state: "available" as const,
  origin: "user" as const,
  requestId: "request-1",
  revision: 1,
  occurredAt: new Date(now).toISOString(),
};
const enqueue = (overrides: { origin?: "user" | "agent"; requestId?: string } = {}) =>
  enqueueActivityEvent("activity.created", { ...activity, ...overrides }, database, now);
const rows = () => database.select().from(museLinkOutbox).all();
const ok = () => vi.fn<MuseLinkSender>().mockResolvedValue(202);
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "muse-link-test-"));
  writeFileSync(join(directory, "token"), "first-token\n", { mode: 0o600 });
  vi.stubEnv("WORKSPACE_MUSE_LINK_URL", url);
  vi.stubEnv("WORKSPACE_MUSE_LINK_TOKEN_FILE", join(directory, "token"));
  database = openDatabase(":memory:");
});
afterEach(() => {
  database.$client.close();
  rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

it("queues user events once and skips agent events", () => {
  const eventId = enqueue();
  enqueue();
  enqueue({ origin: "agent", requestId: "agent-request" });
  enqueueActivityEvent(
    "activity.time_changed",
    {
      activityId: "task-1",
      origin: "user",
      requestId: "time-1",
      revision: 2,
      occurredAt: activity.occurredAt,
      changedFields: ["actualSeconds"],
    },
    database,
    now,
  );
  expect(rows().map((row) => JSON.parse(row.body).name)).toEqual([
    "activity.created",
    "activity.time_changed",
  ]);
  expect(rows()[0]).toMatchObject({ eventId, attempts: 0, nextAttemptAt: now });
});

it.each(["WORKSPACE_MUSE_LINK_URL", "WORKSPACE_MUSE_LINK_TOKEN_FILE"])(
  "queues and sends nothing without %s",
  async (name) => {
    enqueue();
    vi.stubEnv(name, "");
    enqueue({ requestId: "request-2" });
    expect(rows()).toHaveLength(1);
    const sender = ok();
    expect(await deliverMuseLinkEvents(database, { now, sender })).toEqual({
      attempted: 0,
      delivered: 0,
    });
    expect(sender).not.toHaveBeenCalled();
  },
);

it("posts the default prompt and event JSON with the bearer token and idempotency key", async () => {
  const eventId = enqueue();
  const sender = ok();
  expect(await deliverMuseLinkEvents(database, { now, sender })).toEqual({
    attempted: 1,
    delivered: 1,
  });
  const [sentUrl, body, headers] = sender.mock.calls[0] ?? [];
  expect(sentUrl).toBe(url);
  expect(headers).toEqual({
    "Content-Type": "application/json",
    Authorization: "Bearer first-token",
    "Idempotency-Key": eventId,
  });
  const parsed = JSON.parse(body ?? "{}");
  expect(Object.keys(parsed)).toEqual(["text"]);
  const [prompt, event, ...rest] = parsed.text.split("\n");
  expect(prompt).toMatch(/^An activity in Ori changed\./);
  expect(rest).toEqual([]);
  expect(JSON.parse(event)).toEqual({
    eventId,
    name: "activity.created",
    timestamp: activity.occurredAt,
    data: activity,
    cursor: null,
  });
  expect(rows()[0]).toMatchObject({ attempts: 1, deliveredAt: now, lastError: null });
});

it("reads the prompt file and the token at send time", async () => {
  enqueue();
  writeFileSync(join(directory, "token"), "rotated-token\n");
  writeFileSync(join(directory, "prompt"), "Custom prompt.\n");
  vi.stubEnv("WORKSPACE_MUSE_LINK_PROMPT_FILE", join(directory, "prompt"));
  const sender = ok();
  await deliverMuseLinkEvents(database, { now, sender });
  const [, body, headers] = sender.mock.calls[0] ?? [];
  expect(headers?.Authorization).toBe("Bearer rotated-token");
  expect(JSON.parse(body ?? "{}").text).toBe(`Custom prompt.\n${rows()[0]?.body}`);
});

it.each([
  { failure: 503, lastError: "http_503" },
  { failure: 408, lastError: "http_408" },
  { failure: 429, lastError: "http_429" },
  { failure: new Error(`connect failed ${url} first-token`), lastError: "transport_error" },
])("retries $lastError with the same key after backoff", async ({ failure, lastError }) => {
  const eventId = enqueue();
  const sender = vi.fn<MuseLinkSender>();
  if (typeof failure === "number") sender.mockResolvedValueOnce(failure);
  else sender.mockRejectedValueOnce(failure);
  sender.mockResolvedValue(200);
  expect(await deliverMuseLinkEvents(database, { now, sender })).toEqual({
    attempted: 1,
    delivered: 0,
  });
  expect(rows()[0]).toMatchObject({
    attempts: 1,
    failedAt: null,
    lastError,
    nextAttemptAt: now + 2000,
  });
  await deliverMuseLinkEvents(database, { now: now + 1999, sender });
  expect(sender).toHaveBeenCalledTimes(1);
  expect(await deliverMuseLinkEvents(database, { now: now + 2000, sender })).toEqual({
    attempted: 1,
    delivered: 1,
  });
  expect(sender.mock.calls.map(([, body, headers]) => [body, headers["Idempotency-Key"]])).toEqual([
    [sender.mock.calls[0]?.[1], eventId],
    [sender.mock.calls[0]?.[1], eventId],
  ]);
});

it.each([400, 401, 404, 422])("fails without retry on HTTP %i", async (status) => {
  enqueue();
  const sender = vi.fn<MuseLinkSender>().mockResolvedValue(status);
  await deliverMuseLinkEvents(database, { now, sender });
  await deliverMuseLinkEvents(database, { now: now + 3_600_000, sender });
  expect(sender).toHaveBeenCalledTimes(1);
  expect(rows()[0]).toMatchObject({ attempts: 1, failedAt: now, lastError: `http_${status}` });
});

it("gives up after eight attempts", async () => {
  enqueue();
  const sender = vi.fn<MuseLinkSender>().mockResolvedValue(503);
  for (let attempt = 0; attempt < 9; attempt++)
    await deliverMuseLinkEvents(database, { now: now + attempt * 3_600_000, sender });
  expect(sender).toHaveBeenCalledTimes(8);
  expect(rows()[0]).toMatchObject({
    attempts: 8,
    failedAt: now + 7 * 3_600_000,
    lastError: "http_503",
  });
});

it("stores no token, URL or error text", async () => {
  enqueue();
  const sender = vi.fn<MuseLinkSender>().mockRejectedValue(new Error(`${url} first-token`));
  await deliverMuseLinkEvents(database, { now, sender });
  const stored = JSON.stringify(rows());
  expect(stored).not.toContain("first-token");
  expect(stored).not.toContain("127.0.0.1");
});

it("leaves the queue untouched when the token file cannot be read", async () => {
  enqueue();
  rmSync(join(directory, "token"));
  const sender = ok();
  await expect(deliverMuseLinkEvents(database, { now, sender })).rejects.toThrow(
    "Could not read WORKSPACE_MUSE_LINK_TOKEN_FILE.",
  );
  expect(sender).not.toHaveBeenCalled();
  expect(rows()[0]).toMatchObject({ attempts: 0, failedAt: null });
});
