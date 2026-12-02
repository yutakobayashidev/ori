# Shared storage

Personal Workspace runs as a single personal server behind Tailscale Serve. The
backend binds to loopback. The configured Tailscale identity is an outer access
check; a separate [owner login](login.md) is required in every deployment mode.
Browser requests that change state must have the configured Origin.

## Runtime configuration

| Variable                     | Value                                              |
| ---------------------------- | -------------------------------------------------- |
| `TWITTER_LITE_ORIGIN`        | Exact Serve HTTPS origin, without a trailing slash |
| `TWITTER_LITE_ALLOWED_LOGIN` | Owner's Tailscale login                            |
| `TWITTER_LITE_DB_PATH`       | Absolute path to the SQLite database on local disk |

## Database and migrations

Drizzle ORM 0.45.3, Drizzle Kit 0.31.11 and better-sqlite3 13.0.3 are pinned.
The driver ships native prebuilds; dependency install scripts remain disabled.
Both the actual Nix Node runtime and the built Nix package have been exercised
with SQLite operations and the packaged backup command.

`drizzle/` contains generated SQL and metadata. `pnpm db:generate` generates
SQL and bundles it into TypeScript for the server. Commit both artifacts with
schema changes. The server applies pending migrations under an immediate
transaction before serving an authorized application request. It enables WAL,
foreign keys and a five-second busy timeout. Deployment does not depend on a
particular working directory or a separate migration command.

Research deck definitions, ordered columns and X relay connection metadata
live in SQLite. Tables from retired features (Mastodon OAuth credentials and
applications, legacy deck imports and Beeper caches) are kept so
existing data survives migrations, but nothing reads or writes them. Saved
Mastodon and Reddit columns stay stored and are hidden.

[MCP Events](mcp-events.md) subscriptions and both delivery queues
(`mcp_event_subscriptions`, `mcp_event_outbox`, `muse_link_outbox`) also live in
SQLite. Subscription signing secrets are encrypted with the key in
`TWITTER_LITE_CREDENTIAL_KEY_FILE`; back up that key file separately from the
database.

Shared task activities also live in SQLite: `activities` stores proposals,
user overrides and execution state; `activity_revision` serializes changes;
`activity_receipts` records exact mutation retries. These tables are included in
the same database backup. Activity publication preserves user-owned edits and
decisions, and sends browser invalidation only after the transaction commits.
See the [Activity MCP contract](activity-mcp-design.md).

## Backups and restore

Use the live SQLite backup API instead of copying only the main file while WAL
is active. The destination must be an absolute path that does not already
exist; backups are mode 0600 and pass a SQLite integrity check.

```sh
TWITTER_LITE_DB_PATH=/absolute/workspace.sqlite \
  nix develop -c pnpm db:backup /absolute/backups/workspace-2026-09-24.sqlite
```

The Nix package exposes the same operation as `twitter-lite-backup`:

```sh
TWITTER_LITE_DB_PATH=/var/lib/twitter-lite/workspace.sqlite \
  twitter-lite-backup /absolute/backups/workspace-2026-09-24.sqlite
```

Run it as an identity that can read the database and write the backup directory.
On NixOS the application uses `DynamicUser`, `StateDirectory=twitter-lite` and
mode 0700.

For restore, stop the service first. Preserve the current state directory as
a separate recovery copy, then restore the verified backup as
`workspace.sqlite` in a clean state directory with the service's ownership and
permissions. Do not leave old `-wal` or `-shm` sidecars beside a restored main
database. Then start the service and verify tasks and decks. Do not attempt to restore a newer
schema into an older application version.
