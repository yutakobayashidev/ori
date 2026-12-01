import type { Page } from "@playwright/test";

export class ActivitiesPage {
  constructor(readonly page: Page) {}
  card(id: string) {
    return this.page.locator(`[data-activity-id="${id}"]`);
  }
  async expand(id: string) {
    await this.card(id).getByRole("button", { expanded: false }).click();
  }
  complete(title: string) {
    return this.page.getByRole("button", { name: `Complete ${title}`, exact: true });
  }
  restore(title: string) {
    return this.page.getByRole("button", { name: `Restore ${title}`, exact: true });
  }
  get later() {
    return this.page.getByRole("button", { name: "Later", exact: true });
  }
  get bringBack() {
    return this.page.getByRole("button", { name: "Bring back", exact: true });
  }
  sources(id: string) {
    return this.card(id).getByRole("region", { name: "Activity sources" });
  }
}
