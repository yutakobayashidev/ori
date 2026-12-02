import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { ResearchRun } from "../research/model";

const timestamps = {
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
};
export const connections = sqliteTable(
  "connections",
  {
    id: text("id").primaryKey(),
    platform: text("platform", { enum: ["twitter", "mastodon", "reddit"] }).notNull(),
    origin: text("origin").notNull(),
    accountId: text("account_id"),
    relayProfile: text("relay_profile"),
    displayName: text("display_name").notNull(),
    status: text("status", {
      enum: ["connected", "disconnected", "expired"],
    }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("connections_account").on(table.platform, table.origin, table.accountId),
    uniqueIndex("connections_relay_profile").on(table.origin, table.relayProfile),
  ],
);

export const decks = sqliteTable(
  "decks",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    revision: integer("revision").notNull().default(1),
    ...timestamps,
  },
  (table) => [check("decks_positive_revision", sql`${table.revision} >= 1`)],
);

export const deckColumns = sqliteTable(
  "deck_columns",
  {
    id: text("id").notNull(),
    deckId: text("deck_id")
      .notNull()
      .references(() => decks.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    source: text("source", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.deckId, table.id] }),
    uniqueIndex("deck_columns_position").on(table.deckId, table.position),
    check("deck_columns_valid_position", sql`${table.position} >= 0`),
  ],
);

// Retired Mastodon OAuth tables (through oauthAttempts) and the legacy browser import marker.
// Definitions stay so future migrations keep archived data; nothing reads or writes them at runtime.
// Credential fields contain opaque authenticated-encryption envelopes, never plaintext.
export const connectionCredentials = sqliteTable("connection_credentials", {
  connectionId: text("connection_id")
    .primaryKey()
    .references(() => connections.id, { onDelete: "cascade" }),
  encryptedToken: text("encrypted_token").notNull(),
  appId: text("app_id").references(() => oauthApps.id, {
    onDelete: "restrict",
  }),
  updatedAt: integer("updated_at").notNull(),
});

export const oauthApps = sqliteTable(
  "oauth_apps",
  {
    id: text("id").primaryKey(),
    origin: text("origin").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    scopes: text("scopes").notNull(),
    clientId: text("client_id").notNull(),
    encryptedClientSecret: text("encrypted_client_secret").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("oauth_apps_configuration").on(table.origin, table.redirectUri, table.scopes),
  ],
);

export const oauthAttempts = sqliteTable("oauth_attempts", {
  stateHash: text("state_hash").primaryKey(),
  browserHash: text("browser_hash").notNull(),
  appId: text("app_id")
    .notNull()
    .references(() => oauthApps.id, { onDelete: "cascade" }),
  encryptedVerifier: text("encrypted_verifier").notNull(),
  connectionId: text("connection_id").references(() => connections.id, {
    onDelete: "cascade",
  }),
  expiresAt: integer("expires_at").notNull(),
  consumedAt: integer("consumed_at"),
});

export const legacyImports = sqliteTable("legacy_imports", {
  id: text("id").primaryKey(),
  payloadHash: text("payload_hash").notNull(),
  deckIds: text("deck_ids", { mode: "json" }).$type<string[]>().notNull(),
  createdAt: integer("created_at").notNull(),
});

export const researchSessions = sqliteTable("research_sessions", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  status: text("status").$type<ResearchRun["status"]>().notNull(),
  updatedAt: integer("updated_at").notNull(),
  snapshot: text("snapshot", { mode: "json" }).$type<ResearchRun>().notNull(),
});

export const workspaceOwner = sqliteTable(
  "workspace_owner",
  {
    id: integer("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    onboardingCompletedAt: integer("onboarding_completed_at"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [check("workspace_owner_singleton", sql`${table.id} = 1`)],
);

export const authSessions = sqliteTable("auth_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  ownerId: integer("owner_id")
    .notNull()
    .references(() => workspaceOwner.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at").notNull(),
});

export const oidcLoginRequests = sqliteTable("oidc_login_requests", {
  tokenHash: text("token_hash").primaryKey(),
  state: text("state").notNull(),
  nonce: text("nonce").notNull(),
  codeVerifier: text("code_verifier").notNull(),
  returnTo: text("return_to").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const activities = sqliteTable("activities", {
  id: text("id").primaryKey(),
  number: integer("number").notNull().default(0).unique(),
  origin: text("origin", { enum: ["user", "agent"] })
    .notNull()
    .default("agent"),
  readAt: integer("read_at"),
  completedAt: integer("completed_at"),
  assessment: text("assessment", { mode: "json" }).$type<
    import("../activities/model").ActivityAssessment
  >(),
  proposal: text("proposal", { mode: "json" })
    .$type<import("../activities/model").ActivityProposal>()
    .notNull(),
  userState: text("user_state").$type<import("../activities/model").ActivityState>().notNull(),
  userOverrides: text("user_overrides", { mode: "json" })
    .$type<import("../activities/model").ActivityOverrides>()
    .notNull(),
  ...timestamps,
});
export const activityNumberSequence = sqliteTable("activity_number_sequence", {
  id: integer("id").primaryKey(),
  lastNumber: integer("last_number").notNull(),
});
export const activityRevision = sqliteTable(
  "activity_revision",
  {
    id: integer("id").primaryKey(),
    revision: integer("revision").notNull(),
  },
  (table) => [
    check("activity_revision_singleton", sql`${table.id} = 1`),
    check("activity_revision_nonnegative", sql`${table.revision} >= 0`),
  ],
);
export const activityReceipts = sqliteTable("activity_receipts", {
  requestId: text("request_id").primaryKey(),
  inputHash: text("input_hash").notNull(),
  result: text("result", { mode: "json" })
    .$type<import("../activities/model").ActivityReceipt>()
    .notNull(),
});

// Retain the historical table so future migrations preserve archived data. No runtime readers or writers.
export const communicationLogs = sqliteTable(
  "communication_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind").$type<"mcp-write" | "mcp-event">().notNull(),
    direction: text("direction").$type<"incoming" | "outgoing">().notNull(),
    name: text("name").notNull(),
    occurredAt: integer("occurred_at").notNull(),
    durationMs: integer("duration_ms").notNull(),
    outcome: text("outcome").$type<"success" | "error">().notNull(),
    status: integer("status"),
    requestId: text("request_id"),
    eventId: text("event_id"),
    subscriptionId: text("subscription_id"),
    attempt: integer("attempt"),
    activityIds: text("activity_ids", { mode: "json" }).$type<string[]>().notNull(),
    request: text("request", { mode: "json" }),
    response: text("response", { mode: "json" }),
  },
  (table) => [index("communication_logs_time").on(table.occurredAt)],
);

// Subscriptions can still hold rows for retired Beeper events; delivery expires them.
export const mcpEventSubscriptions = sqliteTable("mcp_event_subscriptions", {
  id: text("id").primaryKey(),
  owner: text("owner").notNull(),
  name: text("name").notNull(),
  argumentsJson: text("arguments_json").notNull(),
  callbackUrl: text("callback_url").notNull(),
  secretCiphertext: text("secret_ciphertext").notNull(),
  previousSecretCiphertext: text("previous_secret_ciphertext"),
  rotationExpiresAt: integer("rotation_expires_at"),
  verifiedAt: integer("verified_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  ...timestamps,
});

export const mcpEventOutbox = sqliteTable(
  "mcp_event_outbox",
  {
    id: text("id").primaryKey(),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => mcpEventSubscriptions.id, { onDelete: "cascade" }),
    eventId: text("event_id").notNull(),
    body: text("body").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    createdAt: integer("created_at").notNull(),
    deliveredAt: integer("delivered_at"),
    failedAt: integer("failed_at"),
    lastError: text("last_error"),
  },
  (table) => [
    uniqueIndex("mcp_event_outbox_identity").on(table.subscriptionId, table.eventId),
    index("mcp_event_outbox_due").on(table.nextAttemptAt),
  ],
);

// Activity events queued for muse-link. The body is the event JSON; the prompt, URL and token
// are read at send time and never stored.
export const museLinkOutbox = sqliteTable(
  "muse_link_outbox",
  {
    eventId: text("event_id").primaryKey(),
    body: text("body").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    createdAt: integer("created_at").notNull(),
    deliveredAt: integer("delivered_at"),
    failedAt: integer("failed_at"),
    lastError: text("last_error"),
  },
  (table) => [index("muse_link_outbox_due").on(table.nextAttemptAt)],
);

// Retired Beeper tables. Their definitions stay so future migrations keep archived data;
// nothing reads or writes them at runtime.
export const beeperChatCheckpoints = sqliteTable(
  "beeper_chat_checkpoints",
  {
    targetId: text("target_id").notNull(),
    chatId: text("chat_id").notNull(),
    cursor: text("cursor"),
    anchorMessageId: text("anchor_message_id"),
    pendingAnchorMessageId: text("pending_anchor_message_id"),
    startedAt: text("started_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.targetId, table.chatId] })],
);

export const beeperSeenMessages = sqliteTable(
  "beeper_seen_messages",
  {
    targetId: text("target_id").notNull(),
    chatId: text("chat_id").notNull(),
    messageId: text("message_id").notNull(),
    observedAt: text("observed_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.targetId, table.chatId, table.messageId] })],
);

export const beeperConversations = sqliteTable("beeper_conversations", {
  id: text("id").primaryKey(),
  targetId: text("target_id").notNull(),
  accountId: text("account_id").notNull(),
  chatId: text("chat_id").notNull(),
  data: text("data", { mode: "json" }).notNull(),
  observedAt: integer("observed_at").notNull(),
});

export const beeperMessages = sqliteTable("beeper_messages", {
  id: text("id").primaryKey(),
  targetId: text("target_id").notNull(),
  accountId: text("account_id").notNull(),
  chatId: text("chat_id").notNull(),
  messageId: text("message_id").notNull(),
  data: text("data", { mode: "json" }).notNull(),
  observedAt: integer("observed_at").notNull(),
});

export const beeperMediaAssets = sqliteTable("beeper_media_assets", {
  id: text("id").primaryKey(),
  targetId: text("target_id").notNull(),
  sourceUri: text("source_uri").notNull(),
  observedAt: integer("observed_at").notNull(),
});

export const beeperMessageSends = sqliteTable(
  "beeper_message_sends",
  {
    id: text("id").primaryKey(),
    requestId: text("request_id").notNull().unique(),
    payloadHash: text("payload_hash").notNull(),
    activityId: text("activity_id").notNull(),
    targetId: text("target_id").notNull(),
    accountId: text("account_id").notNull(),
    chatId: text("chat_id").notNull(),
    actualChatId: text("actual_chat_id"),
    body: text("body").notNull(),
    replyToMessageId: text("reply_to_message_id"),
    draftHash: text("draft_hash").notNull(),
    expectedRevision: integer("expected_revision").notNull(),
    state: text("state")
      .$type<"queued" | "submitting" | "accepted" | "succeeded" | "failed" | "unknown">()
      .notNull(),
    pendingMessageId: text("pending_message_id"),
    messageId: text("message_id"),
    errorCode: text("error_code"),
    upstreamStatus: text("upstream_status"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("beeper_send_draft_claim").on(
      table.activityId,
      table.expectedRevision,
      table.draftHash,
    ),
  ],
);

export const activityTime = sqliteTable("activity_time", {
  activityId: text("activity_id")
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  remainingEstimate: text("remaining_estimate", { mode: "json" }).$type<
    import("../focus/model").RemainingEstimate
  >(),
  remainingOverride: text("remaining_override", { mode: "json" }).$type<
    import("../focus/model").RemainingEstimate
  >(),
  estimateUpdatedAt: integer("estimate_updated_at"),
  userEstimateUpdatedAt: integer("user_estimate_updated_at"),
  initialEstimatedMinutes: integer("initial_estimated_minutes"),
  initialCaptured: integer("initial_captured", { mode: "boolean" }).notNull().default(false),
});
export const focusSessions = sqliteTable(
  "focus_sessions",
  {
    id: text("id").primaryKey(),
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    budgetSeconds: integer("budget_seconds").notNull(),
    timeZone: text("time_zone").notNull(),
    state: text("state").$type<"running" | "paused" | "ended">().notNull(),
    startedAt: integer("started_at").notNull(),
    runningSince: integer("running_since"),
    elapsedActiveSeconds: integer("elapsed_active_seconds").notNull(),
    endedAt: integer("ended_at"),
  },
  (table) => [
    uniqueIndex("focus_single_unfinished")
      .on(sql`(1)`)
      .where(sql`${table.state} != 'ended'`),
  ],
);
export const workLogs = sqliteTable("work_logs", {
  id: text("id").primaryKey(),
  activityId: text("activity_id")
    .notNull()
    .references(() => activities.id, { onDelete: "cascade" }),
  durationSeconds: integer("duration_seconds").notNull(),
  occurredOn: text("occurred_on").notNull(),
  source: text("source").$type<"manual" | "timer">().notNull(),
  focusSessionId: text("focus_session_id")
    .unique()
    .references(() => focusSessions.id),
  startedAt: integer("started_at"),
  endedAt: integer("ended_at"),
  note: text("note"),
  createdAt: integer("created_at").notNull(),
});
export const daySelections = sqliteTable(
  "day_selections",
  {
    activityId: text("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    timeZone: text("time_zone").notNull(),
    section: text("section").$type<"focus" | "optional">().notNull(),
    rank: integer("rank").notNull(),
    origin: text("origin").$type<"user" | "agent">().notNull(),
    reason: text("reason"),
    userAdjustedAt: integer("user_adjusted_at"),
    excluded: integer("excluded", { mode: "boolean" }).notNull().default(false),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.date, table.activityId] })],
);

export const activityAudit = sqliteTable(
  "activity_audit",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    activityId: text("activity_id").notNull(),
    operation: text("operation").notNull(),
    actor: text("actor")
      .$type<import("../activities/audit-model").ActivityAuditContext["actor"]>()
      .notNull(),
    channel: text("channel")
      .$type<import("../activities/audit-model").ActivityAuditContext["channel"]>()
      .notNull(),
    requestId: text("request_id").notNull(),
    revision: integer("revision").notNull(),
    occurredAt: integer("occurred_at").notNull(),
    before: text("before", { mode: "json" }).$type<
      import("../activities/audit-model").ActivityAuditSnapshot
    >(),
    after: text("after", { mode: "json" }).$type<
      import("../activities/audit-model").ActivityAuditSnapshot
    >(),
  },
  (table) => [
    uniqueIndex("activity_audit_request_activity").on(table.requestId, table.activityId),
    index("activity_audit_activity_id").on(table.activityId, table.id),
  ],
);
