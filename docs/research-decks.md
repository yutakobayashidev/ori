# Research decks

## Workspace

Research lives at `/deck`. Its columns are X (Twitter) sources created by the
research chat or by deck tools; there is no manual column editor, Browse view,
or legacy import. SNS timeline reading is handled by the separate Noren client.

A collapsible shadcn/ui sidebar based on `sidebar-09` switches between research
chat and deck management. The chat panel and chat-history strip are hidden
initially; selecting Research chat opens them. Closing the panel restores the
full deck reading area. Deck management switches, creates, renames, saves and
deletes decks. Ordered columns have no count limit and scroll independently;
only the active deck mounts and fetches its columns. On mobile, the sidebar
opens as a sheet. Column menus offer ordering and deletion (with undo).
Infinite scrolling loads the next page near the end of a feed; refresh remains
manual. Failed page requests keep the loaded posts and require Retry. The chat
uses MessageScroller, Message, Bubble, Marker and InputGroup with the existing
research backend.

Original-post links open their source site; conversation threads are not
rendered in the app.

## Definitions and connections

`src/features/decks/model.ts` validates deck IDs, titles, ordered columns, and
unique column IDs within each deck. Each column contains `id`, `title`,
`connectionId`, and a Twitter `source`.

| Source kind | Conditions                                              |
| ----------- | ------------------------------------------------------- |
| `search`    | Native `query`, `product` (`Top`/`Latest`), `following` |
| `user`      | `target`: handle or X/Twitter profile URL               |
| `list`      | `target`: numeric list ID or X/Twitter list URL         |

`connectionId` is the account binding, distinct from a deck's name. Connections
resolve to profiles discovered from the configured relay. Rows for retired
Mastodon accounts and saved Mastodon/Reddit columns stay in the database but are
hidden; they are not loaded, listed, or fetched. There is no global account
selector or fallback to another account. Missing or disconnected bindings
produce errors.

The complete source and connection ID form query-cache identity. Equal
conditions on the same connection share pages; different connections retain
separate results and cursors. Deck synchronization does not poll post feeds.

## Implementation boundaries

- `use-research-feed.ts` requests pages and keys the cache by connection and
  source. Server functions resolve relay profiles and fetch upstream pages.
- `platforms/types.ts` defines normalized `ResearchPost` and `ResearchPage`
  records consumed by cards and column tools, without raw provider responses
  or credentials.

Twitter posts use `twitter:<id>` keys. Cards keep content-warning and
sensitive-media handling for posts captured in older research conversations.

## Saved decks and temporary views

SQLite is authoritative for saved definitions. Creating a named deck through
the UI saves it; subsequent saved-deck edits and deletions use a revision check
in a transaction. A stale revision is rejected. Save failures remain visible
and do not report unsaved edits as persisted.

Saved decks refresh on focus and every five seconds while visible. Refresh is
held while a dialog is open. The `deck` URL parameter selects the active view;
selecting a deck does not switch another device's view. Browser history restores
selection, and saved decks can be opened from a copied URL. Deleting the active deck selects a remaining one. When none remain, the
app opens an empty temporary view.

WebMCP-created views are temporary by default. Temporary copies of saved decks
also remain in this tab's memory. Editing them does not write to SQLite. The
explicit save action replaces a temporary view with a shared saved deck,
preserving its ID for idempotent retries. Failed saves retain temporary
content. Temporary views remain in the browser's in-memory workspace across
internal navigation, but disappear on reload. Only definitions are saved:
posts, cursors, and scroll positions are not archived.

Research chats separately retain the agent-generated deck and last supplied
deck context. Reopening a saved chat reconstructs a temporary view, including
on another device or after a server restart. Chat citations retain a limited
post projection for source navigation; this does not persist the deck's feed
cache, pagination cursors or scroll positions.

## WebMCP

Use `list_connections` to discover bindings, then `set_deck` to create a
temporary view. This example uses an ID returned by discovery:

```json
{
  "title": "WebMCPの反応",
  "columns": [
    {
      "title": "Twitter",
      "connectionId": "twitter-connection-id",
      "source": { "platform": "twitter", "kind": "search", "query": "WebMCP lang:ja" }
    }
  ]
}
```

Read the returned deck ID and call `save_deck` only when the view should be
shared. Replacing a saved deck requires its `deckId` and `expectedRevision`;
include every column to retain. Post loading is asynchronous and can fail
independently of saving. See [all tool contracts](webmcp-prototype.md).

## Verification

Unit tests exercise source normalization, account-specific caches, revisions,
and temporary-view behavior. Playwright uses an isolated SQLite database and
mock relay through real server functions to exercise shared decks across
browser contexts, persistence, pagination, and native WebMCP. Deterministic
automated tests do not require live SNS credentials.

## Conversation execution

The [research runtime](research-runtime.md) uses AI SDK and the Codex app-server
provider. Conversations are selected by URL, with per-conversation background
execution and reconnectable SSE. Opening New chat or another saved conversation
does not stop an existing turn or change another browser's selection.
