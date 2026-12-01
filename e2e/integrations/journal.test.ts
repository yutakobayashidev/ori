import { expect, test } from "../fixtures";

test("keeps corrections as new records and summarizes only selected current facts", async ({
  page,
  a11y,
  journalPage,
  homePage,
  workspacePage,
}) => {
  await homePage.goTo();
  await workspacePage.navigateTo("Journal");
  await page.waitForLoadState("domcontentloaded");
  await expect(journalPage.saveEntry).toBeDisabled();
  await journalPage.entryText.fill("次はレビュー資料の導線を確認する");
  await journalPage.saveEntry.click();
  await expect(journalPage.noteEntries).toContainText("Occurred: Unknown");
  await journalPage.weightTab.click();
  await journalPage.weight.fill("65.2");
  await journalPage.source.fill("自宅の体重計");
  await journalPage.saveEntry.click();
  await journalPage.correctWeight("65.8");
  const weights = journalPage.weightEntries;
  await expect(weights).toHaveCount(2);
  await expect(weights.filter({ hasText: "65.2 kg" })).toContainText("Original");
  await expect(weights.filter({ hasText: "65.8 kg" })).toContainText("Correction");
  await journalPage.summarizeEntries.click();
  const summary = journalPage.summary;
  await expect(summary).toHaveValue(/65.8 kg/);
  await expect(summary).not.toHaveValue(/65.2 kg/);
  await expect(summary).toHaveValue(/Source: 自宅の体重計/);
  await expect(summary).toHaveValue(/Entries with an unknown event time: 2 entries/);
  await journalPage.excludeFromSummary(/次はレビュー資料/);
  await expect(summary).not.toHaveValue(/次はレビュー資料/);
  await expect(summary).toHaveValue(
    /Medication and weight are unknown for periods without entries/,
  );
  expect((await a11y().analyze()).violations).toEqual([]);
});

test("fits journal interactions in narrow screens", async ({
  page,
  a11y,
  journalPage,
  homePage,
  workspacePage,
}) => {
  for (const width of [320, 375, 414, 768]) {
    await page.setViewportSize({ width, height: 850 });
    await homePage.goTo();
    await workspacePage.navigateTo("Journal");
    await journalPage.weightTab.click();
    await expect(journalPage.weight).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 320) expect((await a11y().analyze()).violations).toEqual([]);
  }
});
