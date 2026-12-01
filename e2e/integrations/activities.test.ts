import { activityProposals, expect, test } from "../activity-fixtures";
import { ActivitiesPage } from "../models/ActivitiesPage";

test("shares published chores and message-sourced tasks with Home and MCP without losing user changes", async ({
  page,
  context,
  homePage,
  activitiesPage,
  activityMcp,
}) => {
  await homePage.goTo();
  await expect(activitiesPage.card("buy-detergent")).toHaveCount(0);
  expect((await activityMcp.context()).activities).toEqual([]);
  await activityMcp.publish();
  await expect(activitiesPage.card("buy-detergent")).toBeVisible();
  await expect(activitiesPage.card("review-times")).toBeVisible();
  await expect(activitiesPage.card("send-documents")).toBeVisible();
  await activitiesPage.complete("Buy detergent").click();
  await expect(activitiesPage.card("buy-detergent")).toHaveAttribute("data-status", "done");
  await activitiesPage.expand("review-times");
  await expect(activitiesPage.sources("review-times")).toContainText(
    "Please review the materials and suggest two times.",
  );
  await activitiesPage.card("review-times").getByRole("button", { name: "Later" }).click();
  await expect
    .poll(
      async () =>
        (await activityMcp.context()).activities.find((item) => item.id === "review-times")
          ?.userState,
    )
    .toBe("deferred");
  const before = await activityMcp.context();
  expect(before.activities.find((item) => item.id === "send-documents")?.userState).toBe(
    "available",
  );
  const refreshed = activityProposals.map((proposal) => ({
    ...proposal,
    detail: "A newer agent suggestion",
  }));
  await activityMcp.publish(refreshed);
  const after = await activityMcp.context();
  expect(after.activities).toHaveLength(3);
  expect(after.activities.find((item) => item.id === "review-times")).toMatchObject({
    userState: "deferred",
    proposal: { detail: "A newer agent suggestion" },
  });
  expect(after.activities.find((item) => item.id === "buy-detergent")?.userState).toBe("completed");
  await page.reload();
  await expect(activitiesPage.card("review-times")).toHaveCount(0);
  const device = await context.newPage();
  try {
    const other = new ActivitiesPage(device);
    await device.goto("/");
    await expect(other.card("buy-detergent")).toHaveAttribute("data-status", "done");
    await activityMcp.publish([
      {
        id: "later-chore",
        kind: "task",
        title: "Take the recycling out",
        nextAction: "Bring the paper bag downstairs",
        sources: [],
      },
    ]);
    await expect(activitiesPage.card("later-chore")).toBeVisible();
    await expect(other.card("later-chore")).toBeVisible();
    await device.reload();
    await expect(other.card("later-chore")).toBeVisible();
  } finally {
    await device.close();
  }
});

test("retries publication without duplicates and rejects invalid batches without partial writes", async ({
  activityMcp,
}) => {
  const input = {
    requestId: "stable-publication",
    expectedRevision: 0,
    activities: activityProposals,
  };
  const receipt = await activityMcp.tool("publish_activities", input);
  expect(receipt.ok).toBe(true);
  expect(await activityMcp.tool("publish_activities", input)).toEqual(receipt);
  expect(
    await activityMcp.tool("publish_activities", { ...input, requestId: "stale" }),
  ).toMatchObject({ ok: false, error: { code: "revision-conflict" } });
  const snapshot = await activityMcp.context();
  expect(
    await activityMcp.tool("publish_activities", {
      requestId: "invalid",
      expectedRevision: snapshot.revision,
      activities: [
        {
          id: "valid-sibling",
          kind: "task",
          title: "Valid sibling",
          nextAction: "Do the chore",
          sources: [],
        },
        {
          id: "invalid-sibling",
          kind: "reply",
          title: "Retired reply kind",
          nextAction: "Check",
          sources: [],
        },
      ],
    }),
  ).toMatchObject({ ok: false, error: { code: "invalid-input" } });
  expect(await activityMcp.context()).toEqual({ ...snapshot, serverNow: expect.any(Number) });
});
