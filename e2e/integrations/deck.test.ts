import { expect, test } from "../fixtures";
import { DeckPage } from "../models/DeckPage";

test.beforeEach(async ({ deckPage, workspacePage }) => {
  await deckPage.goTo();
  await expect(deckPage.saveAsDeck).toBeEnabled();
  await deckPage.saveAsDeck.click();
  await workspacePage.showDeckManagement();
  await expect(deckPage.savedNotice).toBeVisible();
  await workspacePage.closeMobileSidebar();
});

test("creates, switches, renames and deletes persisted deck profiles", async ({
  page,
  deckPage,
  workspacePage,
}) => {
  await deckPage.rename.click();
  await deckPage.deckName.fill("最初の調査");
  await deckPage.saveName.click();
  await workspacePage.showDeckManagement();
  await deckPage.createDeck.click();
  await deckPage.newDeckName.fill("別の調査");
  await deckPage.confirmCreate.click();
  await expect(deckPage.columns).toHaveCount(0);
  await workspacePage.showDeckManagement();
  await deckPage.deckProfile.selectOption({ label: "最初の調査" });
  await workspacePage.closeMobileSidebar();
  await expect(deckPage.heading).toHaveText("最初の調査");
  await page.reload();
  await expect(deckPage.heading).toHaveText("最初の調査");
  await workspacePage.showDeckManagement();
  await deckPage.deckProfile.selectOption({ label: "別の調査" });
  await workspacePage.closeMobileSidebar();
  await expect(deckPage.heading).toHaveText("別の調査");
  await workspacePage.showDeckManagement();
  await deckPage.deleteDeck.click();
  await deckPage.confirmDelete.click();
  await page.reload();
  await expect(deckPage.heading).toHaveText("最初の調査");
  await workspacePage.showDeckManagement();
  await expect(deckPage.profileOptions).toHaveCount(1);
});

test("keeps an unsaved rename through remote edits and rejects its stale save", async ({
  page,
  deckPage,
  browser,
  baseURL,
}) => {
  const other = await browser.newContext({
    storageState: await page.context().storageState(),
    baseURL,
    extraHTTPHeaders: { "Tailscale-User-Login": "owner@twitter-lite.invalid" },
  });
  try {
    const device = await other.newPage();
    const deviceDeck = new DeckPage(device);
    await deviceDeck.goTo();
    await deckPage.rename.click();
    await deckPage.deckName.fill("編集中の名前");
    await deviceDeck.rename.click();
    await deviceDeck.deckName.fill("別の端末の変更");
    await deviceDeck.saveName.click();
    await expect(deviceDeck.heading).toHaveText("別の端末の変更");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(deckPage.deckName).toHaveValue("編集中の名前");
    await deckPage.saveName.click();
    await expect(deckPage.alert).toContainText("This deck changed on another device");
    await expect(deckPage.deckName).toHaveValue("編集中の名前");
    await page.keyboard.press("Escape");
    await deckPage.reloadLatest.click();
    await expect(deckPage.heading).toHaveText("別の端末の変更");
  } finally {
    await other.close();
  }
});

test("preserves a new deck dialog and its typed name across the mobile breakpoint", async ({
  page,
  deckPage,
  workspacePage,
}) => {
  await workspacePage.showDeckManagement();
  await deckPage.createDeck.click();
  const dialog = deckPage.createDialog;
  await deckPage.newDeckName.fill("画面を回転しても残る調査");
  for (const width of [1024, 375, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(dialog).toHaveCount(1);
    await expect(dialog).toBeVisible();
    await expect(deckPage.newDeckName).toHaveValue("画面を回転しても残る調査");
    await expect(deckPage.newDeckTitleInput).toHaveCount(1);
  }
  await deckPage.confirmCreate.click();
  await expect(dialog).toHaveCount(0);
  await expect(deckPage.heading).toHaveText("画面を回転しても残る調査");
});
