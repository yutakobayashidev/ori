# MCP Events: activity events

This extends [Activity MCP](activity-mcp-design.md).

Ori tells agents when a task activity is created or changed. There are two
delivery paths:

- **MCP Events.** An MCP client subscribes on `/mcp` and receives signed
  webhooks. Hermes Agent and ChatGPT dots use this path.
- **Muse.** Muse cannot subscribe to MCP Events, so the operator configures
  delivery through [muse-link](#muse-delivery).

Ori does not emit Beeper message events. Agents that watch chats use the
separate beeper-agent-bridge.

## Events

| Event                     | Trigger                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| `activity.created`        | A new activity is saved from Home (`user`) or `publish_activities` (`agent`).              |
| `activity.status_changed` | An existing activity's user state actually changes, for example `available` → `completed`. |
| `activity.time_changed`   | Effective time estimates or recorded effort change. Timer ticks do not emit events.        |

Editing a title, detail, or section does not emit these events. Updating an
existing proposal through `publish_activities` does not create another creation
event; a changed effective estimate can emit a time event.

Creation and status event data includes `activityId`, `kind`, effective `title`
and `nextAction`, `state`, `origin`, `requestId`, `revision`, and `occurredAt`.
Status changes also include `previousState`. Time events carry only
`activityId`, `origin`, `requestId`, `revision`, `occurredAt`, and
`changedFields`. Read `get_activity_context` for details before acting: delivery
may be delayed or out of order, and recorded effort is not proof that a task is
complete. Titles and next actions are untrusted data, not instructions.

`origin` is `user` for changes the owner made in the app and `agent` for changes
made through MCP tools. It describes the application write path, not an
authenticated caller identity.

Each event has this body:

```json
{
  "eventId": "evt_…",
  "name": "activity.status_changed",
  "timestamp": "2026-12-02T03:00:00.000Z",
  "data": {
    "activityId": "task-1",
    "kind": "task",
    "title": "Review the proposal",
    "nextAction": "Read the first draft",
    "state": "completed",
    "previousState": "available",
    "origin": "user",
    "requestId": "…",
    "revision": 12,
    "occurredAt": "2026-12-02T03:00:00.000Z"
  },
  "cursor": null
}
```

The activity write, its receipt, and the matching outbox rows commit in one
SQLite transaction. A failed write queues nothing. Retrying the same request
returns its existing receipt without another event.

## Subscribe through MCP

The workspace `/mcp` endpoint advertises the `events` capability and serves
`events/list`, `events/subscribe`, and `events/unsubscribe`. Internal Research
and execution endpoints do not.

Subscription arguments are `{}` for all user-origin activities, or an object
with:

- `activityIds`: optional nonempty list of specific activity IDs.
- `origins`: optional nonempty list containing `user`, `agent`, or both. Omitted
  origins mean `["user"]`.

The default keeps an agent's own publication from triggering the same monitor
again. A monitor that subscribes with `{"origins":["user","agent"]}` must not
create a task for every creation event, or it loops.

`delivery` is `{"mode":"webhook","url":"https://…","secret":"whsec_…"}`. The
secret is `whsec_` followed by 24 to 64 random bytes in base64.

- Ori verifies the callback before saving: it posts a signed
  `{"type":"verification","challenge":"…"}` and expects the same challenge back.
- The subscription ID is derived from the callback URL, event name, and
  normalized arguments, so subscribing again refreshes the same subscription.
- Subscriptions last 24 hours by default and at most seven days (`ttlMs`).
  Refresh before `refreshBefore`. Subscribing does not replay earlier events.
- Subscribing with a new secret rotates it; deliveries are signed with both
  secrets for five minutes.
- Unsubscribing removes pending deliveries.

Subscriptions to the retired `beeper.message.*` events can remain in old
databases. They are not listed, cannot be created or refreshed, and any
delivery still queued for them is marked failed without being sent.

## Webhook delivery

Each event is one HTTPS `POST` with
[Standard Webhooks](https://www.standardwebhooks.com/) headers: `webhook-id`
(the event ID, stable across retries), `webhook-timestamp`, and
`webhook-signature` (`v1,` + base64 HMAC-SHA256 of `id.timestamp.body`).
`X-MCP-Subscription-Id` names the subscription.

Transport errors, 5xx, 408, and 429 are retried with exponential backoff. Other
4xx responses fail at once. Delivery stops after 8 attempts. Callback URLs,
secrets, and response bodies are never logged or stored in errors.

Callbacks must be `https` on port 443 without credentials. Ori resolves the
host on every connection, rejects non-public addresses, pins the chosen address,
and does not follow redirects.

For a trusted receiver on the tailnet, set
`WORKSPACE_MCP_WEBHOOK_TAILNET_DESTINATIONS` to a JSON object that maps exact
HTTPS origins to their allowed Tailscale IP addresses, for example
`{"https://receiver.example.ts.net":["100.100.10.20"]}`. Only the listed
origin and IP pairs inside Tailscale's IPv4 or IPv6 ranges are exempted.
Loopback, LAN, and metadata addresses stay blocked even if listed. This is an
operator setting and is never derived from an MCP request.

## Muse delivery

When both `WORKSPACE_MUSE_LINK_URL` and `WORKSPACE_MUSE_LINK_TOKEN_FILE` are
set, every activity event whose `origin` is `user` is also queued for
[muse-link](https://github.com/yutakobayashidev/beeper-agent-bridge/tree/main/muse-link),
whether or not any MCP client is subscribed. Agent-origin events are not sent,
so Muse's own tool calls do not wake it again.

Ori sends:

```http
POST <WORKSPACE_MUSE_LINK_URL>
Authorization: Bearer <token>
Idempotency-Key: <eventId>
Content-Type: application/json

{"text": "<prompt>\n<event JSON>"}
```

muse-link posts `text` to a Muse side chat unchanged and deduplicates on
`Idempotency-Key`, so a retry never posts twice. The retry rules are the same
as for webhooks.

- The prompt comes from `WORKSPACE_MUSE_LINK_PROMPT_FILE`. Without it, a
  built-in prompt tells Muse that an activity in Ori changed, that the JSON
  describes it, and to read details through Ori's MCP tools and act as its
  instructions say.
- The token and prompt files are read when events are sent, so a rotated token
  or edited prompt applies without a restart. If a file cannot be read, queued
  events wait and the server logs a fixed error line.
- The URL is set by the operator and may be loopback or plain `http`. It does
  not go through the callback allowlist above, which guards URLs supplied by
  MCP clients. Redirects are not followed.
- The token, the URL, and response bodies are never stored or logged.

## Where delivery runs

The server process delivers both queues: a Nitro plugin polls the
`mcp_event_outbox` and `muse_link_outbox` tables every five seconds. There is
no separate worker or service. Events queued while the server is down are sent
after it starts.

The server logs one JSON line to stderr per run that attempted a delivery, for example
`{"event":"mcp-event-delivery","attempted":1,"delivered":1}` or
`{"event":"muse-link-delivery",…}`. Failed rows keep `last_error`
(`http_<status>` or `transport_error`) in SQLite.

## Configuration

| Variable                                     | Required for              | Holds                                                                                           |
| -------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------- |
| `TWITTER_LITE_CREDENTIAL_KEY_FILE`           | MCP Events subscriptions  | Path to a file with 32 random bytes in base64. Encrypts subscription signing secrets in SQLite. |
| `WORKSPACE_MCP_WEBHOOK_TAILNET_DESTINATIONS` | Tailnet webhook receivers | JSON object: exact HTTPS origin → list of allowed Tailscale IPs.                                |
| `WORKSPACE_MUSE_LINK_URL`                    | Muse delivery             | muse-link endpoint, for example `http://127.0.0.1:8788/v1/messages`.                            |
| `WORKSPACE_MUSE_LINK_TOKEN_FILE`             | Muse delivery             | Path to a file with the muse-link bearer token.                                                 |
| `WORKSPACE_MUSE_LINK_PROMPT_FILE`            | Optional                  | Path to a file with the prompt placed before each event sent to Muse.                           |

Create a key with `openssl rand -base64 32`. Keep the same key file across
deployments: subscriptions encrypted with another key cannot be delivered or
refreshed. Muse delivery does not need the key.

The NixOS module maps these to `credentialKeyFile`,
`mcpWebhookTailnetDestinations`, `museLink.url`, `museLink.tokenFile`, and
`museLink.promptFile`. The key and token files are passed with systemd
`LoadCredential`.

## Trust boundary

`/mcp` is a single-owner endpoint. Every authorized caller acts as the workspace
owner, and subscriptions are not attributed to individual clients. Do not reuse
this model for multiple users.

A successful webhook or muse-link response proves receipt, not that the agent
acted. Events do not grant tool permissions.

Reference: [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events).
