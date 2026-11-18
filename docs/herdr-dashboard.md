# herdr-core agent dashboard

`/agents` displays external agents managed by **herdr-core (`hc`)**, independently of Ori activities and execution runs. It uses protocol generation 1 of the core's public JSON-RPC 2.0 API, verified against installed version 0.1.21. It does not use the legacy `herdr` CLI or its pane API. Existing owner authentication protects the page and endpoints.

## Connection

On this host, the standard endpoint is `/run/user/1000/herdr-core/default.sock`. The dashboard resolves `ORI_HERDR_CORE_SOCKET`, then `HC_SOCKET`, then the standard runtime/state socket for `HC_SESSION` (default `default`). It connects to a running core without starting or restarting it.

For a custom core endpoint, or a `socket` override in hc's config file, explicitly set:

```sh
ORI_HERDR_CORE_SOCKET=/absolute/path/to/core.sock
ORI_HERDR_DATA_DIR=/absolute/path/to/herdr-dashboard
```

`ORI_HERDR_DATA_DIR` stores only the dashboard's observed history; it defaults to `.data/herdr-dashboard`. No report files need to be shared with agents. Containers need the core socket mounted. Windows needs an explicit named-pipe endpoint. Connected remote machines are included in the core subscription as addresses such as `server/t7`.

Open **Agents** in the sidebar. Arrow keys select rows; click or Space expands details. Enter or **Open in Herdr** invokes `herdr-app do agent.focus` with the selected terminal address after verifying its identity against the core. The app must be running on the server host and connected to this same core; `HERDR_APP_HOME` selects its window, and `ORI_HERDR_APP_BIN` can select its executable. With a headless core, use `hc attach <address>` from a terminal instead. The dashboard never sends input or approves questions for an agent.

## Native state and optional work plans

The dashboard reads program-reported `status.state`, `status.msg`, `status.kind`, `status.progress` and additional `records` directly. A blocked permission/question is **Needs you**; error is separate. **Done** means the program reported done, not that the person has reviewed it. **Exited** describes terminal lifetime independently. Programs without agent reports are excluded; an agent with an unknown status remains Unknown. Progress is displayed only when explicitly reported in 0–100, or from the counts in an optional work plan. No remaining-time estimate is invented.

Detailed checklists, links and waiting-on-others reports use core documents. Inside the agent's hc terminal:

```sh
pnpm exec tsx /path/to/ori/scripts/herdr-report.ts <<'JSON'
{
  "task": "Fix the dashboard query",
  "waiting": { "who": "you", "action": "Approve the proposed query" },
  "tasks": [
    { "title": "Reproduce the issue", "status": "done" },
    { "title": "Correct the query", "status": "working" },
    { "title": "Run regression tests", "status": "pending" }
  ],
  "report": "The query selects the last sample rather than the maximum.",
  "links": [{ "label": "PR #123", "url": "https://github.com/owner/repo/pull/123" }]
}
JSON
```

The reporter uses `HC_TERMINAL_ID`, fetches the terminal through `terminal.get`, validates the report and writes `ori-report-<terminal-id>` using `doc.get` / `doc.set`. Core persists the document and emits a `doc` event. Writes carry the current version; concurrent conflicts are reported rather than silently overwriting another author. Remote reports are read with `doc.get { on: machine }`.

A report replaces the previous report. Omit `waiting` when work resumes. For another person's response use `who: "others"`, `person`, and `action`. Terminal birth, root program PID, launch command and native `*.session` labels bind the report to its program. A replacement program or session label invalidates an old report. Without a native session label, a new conversation inside the same process cannot be distinguished automatically. Reports remain dated until replaced. Core's blocked/error state and terminal exit take precedence over report-derived waiting reasons.

## Events and history

The connection sends `hello {generation:1}`, then `events.subscribe {}` in plain JSON-RPC mode. The subscription returns both the initial terminals and a sequence boundary. Subsequent `event` notifications update the cache; `missed` replaces it with a fresh snapshot and older buffered sequence numbers are ignored. Heartbeats keep the connection alive. Reconnect starts a new sequence, reloads terminals and refetches documents. No polling or terminal screen parsing is used.

While a dashboard is connected, observed state changes and work reports are persisted under `ORI_HERDR_DATA_DIR/history`. The latest 200 entries per program survive reloads and server restarts. First observation is labeled explicitly. No history is collected while all dashboards are closed, and disconnected periods cannot be reconstructed. A disconnect leaves the last snapshot visible but disables focus actions until the next snapshot.

References: [core transport and event contract](https://github.com/herdrdev/herdr-core/blob/master/schema/README.md), [endpoint rules](https://github.com/herdrdev/herdr-core/blob/master/docs/security.md#state-and-endpoints), [original list reference](https://x.com/gosukenator/status/2122906948286939205), [timeline reference](https://x.com/miyagawa/status/2122596798401581364).
