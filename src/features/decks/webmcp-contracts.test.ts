import { describe, expect, it } from "vite-plus/test";
import type { Connection } from "#/features/connections/model";
import { prepareDeck } from "./webmcp-contracts";

const account = (id: string): Connection => ({
  id,
  platform: "twitter",
  origin: "https://relay.invalid",
  accountId: null,
  displayName: id,
  status: "connected",
});
const column = {
  title: "観点",
  connectionId: "main",
  source: { kind: "search", query: "AI" },
};
describe("deck tool input", () => {
  it("preserves more than six ordered columns through tool validation", () => {
    const columns = Array.from({ length: 12 }, (_, index) => ({
      ...column,
      id: `column-${index}`,
      title: `Search ${index}`,
    }));
    const deck = prepareDeck({ title: "Research", columns }, [account("main")]);
    expect(deck.columns.map(({ id, title }) => ({ id, title }))).toEqual(
      columns.map(({ id, title }) => ({ id, title })),
    );
  });
  it("fills Twitter defaults and assigns independent deck and column IDs", () => {
    const deck = prepareDeck({ title: "調査", columns: [column, column] }, [account("main")]);
    expect(deck.columns[0]?.source).toEqual({
      platform: "twitter",
      kind: "search",
      query: "AI",
      product: "Latest",
      following: false,
    });
    expect(new Set([deck.id, ...deck.columns.map((column) => column.id)]).size).toBe(3);
  });
  it("keeps supplied identities and rejects duplicates", () => {
    const identified = { ...column, id: "existing" };
    expect(
      prepareDeck({ deckId: "research", title: "調査", columns: [identified] }, [account("main")]),
    ).toMatchObject({ id: "research", columns: [{ id: "existing" }] });
    expect(() =>
      prepareDeck({ title: "調査", columns: [identified, identified] }, [account("main")]),
    ).toThrow("Column IDs must be unique.");
  });
  it("rejects unavailable profiles before applying a definition", () => {
    expect(() => prepareDeck({ title: "調査", columns: [column] }, [account("work")])).toThrow(
      "Unavailable connection",
    );
  });
  it("accepts user and list columns bound to separate profiles", () => {
    const deck = prepareDeck(
      {
        title: "調査",
        columns: [
          { ...column, source: { kind: "user", target: "@alice" } },
          {
            ...column,
            connectionId: "work",
            source: { kind: "list", target: "123" },
          },
        ],
      },
      [account("main"), account("work")],
    );
    expect(deck.columns.map((column) => column.connectionId)).toEqual(["main", "work"]);
    expect(deck.columns.map((column) => column.source.kind)).toEqual(["user", "list"]);
  });
  it("rejects unsupported platforms and overlong queries", () => {
    expect(() =>
      prepareDeck(
        {
          title: "調査",
          columns: [
            {
              ...column,
              source: { kind: "search", platform: "nostr", query: "AI" },
            },
          ],
        },
        [account("main")],
      ),
    ).toThrow("Invalid input");
    expect(() =>
      prepareDeck(
        {
          title: "調査",
          columns: [
            {
              ...column,
              source: {
                kind: "search",
                query: "a".repeat(512),
                following: true,
              },
            },
          ],
        },
        [account("main")],
      ),
    ).toThrow("512 characters");
  });
});

it("rejects retired Mastodon and Reddit sources", () => {
  for (const source of [
    { platform: "mastodon", kind: "hashtag", target: "WebMCP" },
    { platform: "reddit", kind: "search", query: "AI agent", sort: "relevance", time: "week" },
  ])
    expect(() =>
      prepareDeck(
        { title: "Retired", columns: [{ title: "Retired", connectionId: "main", source }] },
        [account("main")],
      ),
    ).toThrow(/invalid/i);
});
