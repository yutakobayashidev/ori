import { expect, test } from "../fixtures";

test("keeps a deep link through login", async ({ page, context, journalPage, authPage }) => {
  await context.clearCookies();
  await journalPage.goTo("?q=notes");
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await authPage.signIn();
  await expect(page).toHaveURL(/\/journal\?q=notes$/);
  await expect(journalPage.entryText).toBeVisible();
});
