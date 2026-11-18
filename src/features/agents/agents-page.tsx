import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, ExternalLink, Search, Terminal } from "lucide-react";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { SidebarProvider } from "#/components/ui/sidebar";
import { TooltipProvider } from "#/components/ui/tooltip";
import { WorkspaceNavigation } from "#/components/workspace-navigation";
import { useUrlState } from "#/features/navigation/use-url-state";
import { agentTitle, lane, lanes, orderedAgents, type AgentRow, type AgentSnapshot } from "./model";
import { openAgent } from "./server-functions";

function age(at: number, now: number) {
  const minutes = Math.max(0, Math.floor((now - at) / 60000));
  return minutes < 1
    ? "now"
    : minutes < 60
      ? `${minutes}m`
      : minutes < 1440
        ? `${Math.floor(minutes / 60)}h`
        : `${Math.floor(minutes / 1440)}d`;
}
function Progress({ row }: { row: AgentRow }) {
  const tasks = row.report?.tasks ?? [];
  const reported = row.agent.status?.progress;
  if (!tasks.length)
    return typeof reported === "number" && reported >= 0 && reported <= 100 ? (
      <div className="mt-2 flex max-w-64 items-center gap-3 text-xs text-muted-foreground">
        <progress
          aria-label="Reported progress"
          className="h-1.5 flex-1 accent-vital-blue"
          value={reported}
          max={100}
        />
        <span>{reported}%</span>
      </div>
    ) : null;
  const done = tasks.filter((task) => task.status === "done").length;
  const working = tasks.filter((task) => task.status === "working").length;
  return (
    <div className="mt-2 flex max-w-64 items-center gap-3 text-xs text-muted-foreground">
      <div
        role="progressbar"
        aria-label="Completed steps"
        aria-valuemin={0}
        aria-valuemax={tasks.length}
        aria-valuenow={done}
        className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
      >
        <span
          className="w-[var(--progress)] bg-success"
          style={{ "--progress": `${(done / tasks.length) * 100}%` } as CSSProperties}
        />
        <span
          className="w-[var(--progress)] bg-vital-blue"
          style={{ "--progress": `${(working / tasks.length) * 100}%` } as CSSProperties}
        />
      </div>
      <span>
        {done}/{tasks.length}
      </span>
    </div>
  );
}
function AgentDetails({
  row,
  now,
  busy,
  open,
}: {
  row: AgentRow;
  now: number;
  busy: boolean;
  open: () => void;
}) {
  const [all, setAll] = useState(false);
  const timeline = [...row.timeline].sort((a, b) => b.at - a.at);
  return (
    <div className="grid gap-8 border-t bg-muted/20 p-4 sm:p-6 lg:grid-cols-2">
      <div className="min-w-0 space-y-5">
        {!!row.report?.tasks.length && (
          <section aria-label="Work plan">
            <h3 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Tasks
            </h3>
            <ul className="space-y-2 text-sm">
              {row.report.tasks.map((task, index) => (
                <li key={index} className="flex gap-2">
                  <span
                    className={
                      task.status === "done"
                        ? "text-success"
                        : task.status === "working"
                          ? "text-vital-blue"
                          : "text-muted-foreground"
                    }
                    aria-label={task.status}
                  >
                    {task.status === "done" ? "✓" : task.status === "working" ? "◐" : "○"}
                  </span>
                  <span className="break-words">{task.title}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {row.report?.report && (
          <section>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Latest report{" "}
              <span className="ml-2 font-normal normal-case">
                {age(Date.parse(row.report.updatedAt), now) === "now"
                  ? "just now"
                  : `${age(Date.parse(row.report.updatedAt), now)} ago`}
              </span>
            </h3>
            <p className="whitespace-pre-wrap break-words text-sm leading-6">{row.report.report}</p>
          </section>
        )}
        {row.agent.status?.msg && (
          <p className="whitespace-pre-wrap break-words text-sm leading-6">
            {row.agent.status.msg}
          </p>
        )}
        {Object.keys(row.agent.records).length > 0 && (
          <section aria-label="Related work">
            <h3 className="mb-3 text-xs text-muted-foreground">Related work</h3>
            <ul className="space-y-2 text-sm">
              {Object.entries(row.agent.records).map(([id, record]) => (
                <li key={id} className="break-words">
                  {record.title || id} · {record.state}
                  {record.msg ? ": " + record.msg : ""}
                </li>
              ))}
            </ul>
          </section>
        )}
        {!row.report && !row.agent.status?.msg && (
          <p className="text-sm text-muted-foreground">No work report yet.</p>
        )}
        {row.reportError && (
          <p role="status" className="text-sm text-muted-foreground">
            {row.reportError}
          </p>
        )}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs">
          <dt className="text-muted-foreground">Agent</dt>
          <dd>{row.agent.status?.app || "Unknown"}</dd>
          <dt className="text-muted-foreground">Terminal</dt>
          <dd className="font-mono">{row.agent.address}</dd>
          <dt className="text-muted-foreground">Directory</dt>
          <dd className="break-all font-mono">
            {row.agent.foreground?.cwd || row.agent.cwd || "—"}
          </dd>
          <dt className="text-muted-foreground">Herdr state</dt>
          <dd>
            {row.agent.state === "finished"
              ? "exited (" + (row.agent.exit_code ?? row.agent.reason ?? "unknown") + ")"
              : row.agent.status?.state || "Unknown"}
          </dd>
        </dl>
        {!!row.report?.links.length && (
          <div className="flex flex-wrap gap-3">
            {row.report.links.map((link, index) => (
              <a
                key={index}
                href={link.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm underline underline-offset-4"
              >
                {link.label}
                <ExternalLink className="size-3" />
              </a>
            ))}
          </div>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={busy || row.agent.state !== "live"}
          onClick={open}
        >
          <Terminal className="size-4" />
          Open in Herdr
        </Button>
      </div>
      <section className="min-w-0" aria-label="Agent timeline">
        <h3 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Timeline
        </h3>
        <ol className="space-y-4 border-l pl-4">
          {(all ? timeline : timeline.slice(0, 8)).map((entry) => (
            <li key={entry.id} className="relative text-xs">
              <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-muted-foreground" />
              <time
                className="mb-1 block text-muted-foreground"
                dateTime={new Date(entry.at).toISOString()}
              >
                {new Date(entry.at).toLocaleString()}
              </time>
              <p className="whitespace-pre-wrap break-words leading-5">{entry.text}</p>
            </li>
          ))}
        </ol>
        {timeline.length > 8 && (
          <Button variant="ghost" size="sm" className="mt-3" onClick={() => setAll(!all)}>
            {all ? "Show less" : `Show ${timeline.length - 8} more`}
          </Button>
        )}
      </section>
    </div>
  );
}
export function AgentsPage() {
  const [search, updateSearch] = useUrlState();
  const [snapshot, setSnapshot] = useState<AgentSnapshot>();
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [opening, setOpening] = useState<string>();
  const [now, setNow] = useState(Date.now);
  const [connection, setConnection] = useState(0);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    const events = new EventSource("/api/agents/events");
    events.addEventListener("snapshot", (event) => {
      try {
        setSnapshot(JSON.parse((event as MessageEvent).data));
        setError("");
      } catch {
        setError("Could not read the Herdr update.");
      }
    });
    events.addEventListener("unavailable", (event) => {
      try {
        setError(JSON.parse((event as MessageEvent).data).message);
      } catch {
        setError("Herdr is unavailable.");
      }
    });
    events.onerror = () => setError("Connection lost. Reconnecting…");
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => {
      events.close();
      clearInterval(timer);
    };
  }, [connection]);
  async function open(row: AgentRow) {
    if (opening || error) return;
    setOpening(row.key);
    setActionError("");
    try {
      const result = await openAgent({ data: { terminal: row.agent.address, key: row.key } });
      if (!result.ok) setActionError(result.error);
    } catch {
      setActionError("Could not confirm the focus change. Check Herdr before retrying.");
    } finally {
      setOpening(undefined);
    }
  }
  const query = search.q ?? "";
  const visible = orderedAgents(
    (snapshot?.agents ?? []).filter((row) =>
      `${row.agent.name ?? ""} ${agentTitle(row)} ${row.report?.waiting?.action ?? ""} ${row.agent.cwd ?? ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    ),
  );
  return (
    <TooltipProvider>
      <SidebarProvider className="h-dvh min-h-0 overflow-hidden">
        <WorkspaceNavigation />
        <main className="min-w-0 flex-1 overflow-y-auto bg-background text-foreground">
          <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-3 border-b bg-background px-4 py-4 sm:px-7">
            <h1 className="text-base font-semibold">Agent board</h1>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {lanes.map((group) => {
                const count = snapshot?.agents.filter((row) => lane(row) === group.id).length ?? 0;
                return count ? (
                  <span key={group.id} className={group.color}>
                    {count} {group.label.toLowerCase()}
                  </span>
                ) : null;
              })}
            </div>
            <span className="ml-auto text-xs text-muted-foreground" role="status">
              {error ? "Disconnected · showing last snapshot" : snapshot ? "Live" : "Connecting…"}
            </span>
          </header>
          <div className="mx-auto max-w-7xl px-4 py-5 sm:px-7">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full max-w-xs">
                <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                <Input
                  aria-label="Search agents"
                  placeholder="Search agents…"
                  className="pl-9"
                  value={query}
                  onChange={(event) => updateSearch({ q: event.target.value || undefined })}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                ↑ ↓ select · Enter open in Herdr · Space expand
              </p>
            </div>
            {error && (
              <div className="mb-5 flex flex-wrap items-center gap-3">
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConnection((value) => value + 1)}
                >
                  Retry
                </Button>
              </div>
            )}
            {actionError && (
              <p role="alert" className="mb-4 text-sm text-destructive">
                {actionError}
              </p>
            )}
            {!snapshot && !error && (
              <div aria-label="Loading agents" className="space-y-4">
                {[0, 1, 2].map((id) => (
                  <div key={id} className="h-14 animate-pulse rounded bg-muted" />
                ))}
              </div>
            )}
            {snapshot && !visible.length && (
              <p className="py-16 text-center text-sm text-muted-foreground">
                {query ? "No matching agents." : "No agents in this Herdr session."}
              </p>
            )}
            {lanes.map((group) => {
              const members = visible.filter((row) => lane(row) === group.id);
              if (!members.length) return null;
              return (
                <section key={group.id} aria-label={group.label} className="mb-8">
                  <h2
                    className={`mb-2 border-b pb-3 text-xs font-semibold uppercase tracking-wider ${group.color}`}
                  >
                    {group.label} <span className="ml-2">{members.length}</span>
                  </h2>
                  {members.map((row) => {
                    const expanded = search.agent === row.key;
                    const waiting =
                      row.agent.status?.state === "blocked" && row.report?.waiting?.who !== "you"
                        ? row.agent.status?.msg || "Your input is needed"
                        : row.report?.waiting
                          ? `${row.report.waiting.person || (row.report.waiting.who === "you" ? "You" : "Others")}: ${row.report.waiting.action}`
                          : undefined;
                    return (
                      <article key={row.key} className="border-b last:border-b-0">
                        <button
                          ref={(element) => {
                            if (element) rows.current.set(row.key, element);
                            else rows.current.delete(row.key);
                          }}
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => updateSearch({ agent: expanded ? undefined : row.key })}
                          onKeyDown={(event) => {
                            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                              event.preventDefault();
                              const index = visible.findIndex((item) => item.key === row.key);
                              rows.current
                                .get(
                                  visible[
                                    Math.max(
                                      0,
                                      Math.min(
                                        visible.length - 1,
                                        index + (event.key === "ArrowDown" ? 1 : -1),
                                      ),
                                    )
                                  ]?.key ?? "",
                                )
                                ?.focus();
                            }
                            if (event.key === "Enter") {
                              event.preventDefault();
                              void open(row);
                            }
                          }}
                          className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-sm px-2 py-4 text-left hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:grid-cols-[minmax(8rem,1fr)_minmax(0,3fr)_auto]"
                        >
                          <span className="col-start-1 row-start-1 flex min-w-0 items-center gap-2">
                            <span className={`text-lg leading-5 ${group.color}`} aria-hidden="true">
                              •
                            </span>
                            <span className="truncate font-mono text-xs">
                              {row.agent.name || row.agent.address}
                            </span>
                          </span>
                          <span className="col-start-1 row-start-2 min-w-0 pl-4 sm:col-start-2 sm:row-start-1 sm:pl-0">
                            <span className="block break-words text-sm">
                              {waiting || agentTitle(row)}
                            </span>
                            {waiting && (
                              <span className="mt-1 block break-words text-xs text-muted-foreground">
                                {agentTitle(row)}
                              </span>
                            )}
                            <Progress row={row} />
                          </span>
                          <span className="col-start-2 row-start-1 flex items-center gap-3 text-xs text-muted-foreground sm:col-start-3">
                            <span className="hidden lg:inline">{row.agent.status?.app}</span>
                            <time
                              title="Observed state age"
                              dateTime={new Date(row.observedAt).toISOString()}
                            >
                              {age(row.observedAt, now)}
                            </time>
                            <ChevronDown className={`size-3.5 ${expanded ? "rotate-180" : ""}`} />
                          </span>
                        </button>
                        {expanded && (
                          <AgentDetails
                            row={row}
                            now={now}
                            busy={!!opening || !!error}
                            open={() => void open(row)}
                          />
                        )}
                      </article>
                    );
                  })}
                </section>
              );
            })}
          </div>
        </main>
      </SidebarProvider>
    </TooltipProvider>
  );
}
