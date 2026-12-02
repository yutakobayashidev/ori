import { expect, it } from "vite-plus/test";
import { safeReturnTo } from "./return-to";

it("keeps the selected view through login", () => {
  expect(safeReturnTo("/journal?q=agents#read")).toBe("/journal?q=agents#read");
  expect(safeReturnTo("/board?activity=reply-one")).toBe("/board?activity=reply-one");
  expect(safeReturnTo("/deck?deck=primary&citation=post")).toBe("/deck?deck=primary&citation=post");
});
it.each([
  "https://outside.invalid",
  "//outside.invalid",
  "/\\outside.invalid",
  "/api/auth",
  "/login",
  "/journal\n",
  "/inbox",
  undefined,
])("rejects an unsafe destination: %s", (value) => {
  expect(safeReturnTo(value)).toBe("/");
});
