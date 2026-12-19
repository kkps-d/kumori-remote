import { Badge, Button } from "@kumori/ui";
import { Check, Clock, HardDrive, Monitor, Play, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { mutate } from "./api";
import {
  Cover,
  Empty,
  ErrorNotice,
  Field,
  Freshness,
  Modal,
  SlidingIndicator,
  stateLabel,
  stateTone,
  terminal,
  useTask,
} from "./common";
import type { Game, Workload } from "./types";

export function StopDialog({
  name,
  id,
  admin = false,
  onClose,
  onSubmitted,
}: {
  name: string;
  id: string;
  admin?: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const task = useTask();
  return (
    <Modal
      title={`Stop ${name}?`}
      description="Save inside the game first. Stopping removes the running game, but keeps saved data. If the service is offline, the request waits for it to reconnect."
      onClose={onClose}
    >
      <ErrorNotice error={task.error} />
      <div className="actions">
        <Button variant="secondary" onClick={onClose}>
          Keep running
        </Button>
        <Button
          variant="danger"
          disabled={task.busy || task.uncertain}
          onClick={() =>
            void task.run(async () => {
              await mutate(
                `${admin ? "/api/v1/admin" : "/api/v1"}/workloads/${encodeURIComponent(id)}/stop`,
                {},
                `Stop ${name}`,
              );
              onSubmitted();
              onClose();
            })
          }
        >
          {task.busy ? "Requesting stop…" : "Stop game"}
        </Button>
      </div>
    </Modal>
  );
}

export const activeWorkload = (w: Workload) => !terminal(w.status) && !terminal(w.state ?? "");

function workloadLabel(w: Workload) {
  if (w.status === "pendingStop" || w.status === "recoveryFault") return stateLabel(w.status);
  return stateLabel(w.state ?? w.status);
}

function workloadTone(w: Workload) {
  if (w.status === "pendingStop" || w.status === "recoveryFault") return stateTone(w.status);
  return stateTone(w.state ?? w.status);
}

function duration(start: string, end = new Date().toISOString()) {
  const minutes = Math.floor((Date.parse(end) - Date.parse(start)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return "—";
  if (minutes < 1) return "< 1 m";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hours > 0 ? `${hours} h ${mins} m` : `${mins} m`;
}

function lastPlayedLabel(game: Game, last?: Workload) {
  if (!game.available) return "Currently unavailable";
  if (last) return `Last played ${new Date(last.createdAt).toLocaleDateString()}`;
  return "Never played";
}

function gameStatus(game: Game, current?: Workload) {
  if (current) return workloadLabel(current);
  return game.available ? "Ready to launch" : "Currently unavailable";
}

function sessionDuration(workload: Workload) {
  if (activeWorkload(workload)) return duration(workload.createdAt);
  if (workload.updatedAt) return duration(workload.createdAt, workload.updatedAt);
  return "—";
}

function spec(w: { display?: Game["launchDefaults"] }) {
  if (!w.display) return "Display pending";
  return `${w.display.width} × ${w.display.height} · ${w.display.fps} FPS`;
}

function SessionActions({
  workload,
  error,
  layout = "row",
  onNavigate,
  onStop,
}: {
  workload: Workload;
  error: string;
  layout?: "row" | "stack";
  onNavigate: (p: string) => void;
  onStop: () => void;
}) {
  const disabledReason = !workload.streamReady ? workload.streamUnavailableReason : undefined;
  return (
    <>
      <div className={layout === "stack" ? "actions-stacked" : "actions start"}>
        <Button
          title={disabledReason}
          disabled={
            !workload.streamReady || workload.stale || !!error || workload.desired !== "running"
          }
          onClick={() => onNavigate(`/games/stream/${workload.workloadId}`)}
        >
          <Play size={15} aria-hidden="true" />
          Resume stream
        </Button>
        <Button
          variant="secondary"
          className={layout === "stack" ? "stop-session-btn" : "hero-secondary-btn"}
          disabled={workload.desired === "stopped" || workload.state === "stopping"}
          onClick={onStop}
        >
          <Square size={14} aria-hidden="true" />
          Stop game
        </Button>
      </div>
      {disabledReason && <p className="muted stream-unavailable-note">{disabledReason}</p>}
    </>
  );
}

async function launch(game: Game, display = game.launchDefaults) {
  await mutate(
    "/api/v1/play",
    {
      softwareId: game.softwareId,
      softwareVersion: game.softwareVersion,
      catalogRevision: game.catalogRevision,
      display,
    },
    `Launch ${game.softwareName}`,
  );
}

type PlayerProps = {
  games?: Game[];
  workloads?: Workload[];
  error: string;
  updated?: Date;
  onRefresh: () => void;
  onNavigate: (p: string) => void;
};

export function Library({
  games,
  workloads,
  query,
  error,
  updated,
  onRefresh,
  onNavigate,
}: PlayerProps & { query: string }) {
  const [filter, setFilter] = useState("All");
  const [stopping, setStopping] = useState<Workload>();
  const task = useTask();

  const recent = [...(workloads ?? [])].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  const active = recent.filter(activeWorkload);
  const effectiveFilter = filter === "Running" && !active.length ? "All" : filter;
  const primary = active[0];
  let featured = games?.find((g) => g.softwareId === primary?.softwareId);
  if (!primary) {
    featured =
      recent
        .map((w) => games?.find((g) => g.softwareId === w.softwareId && g.available))
        .find(Boolean) ?? games?.find((g) => g.available);
  }
  const featuredLast = featured
    ? recent.find((w) => w.softwareId === featured.softwareId)
    : undefined;

  let filtered = (games ?? []).filter((g) =>
    `${g.softwareName} ${g.description}`.toLowerCase().includes(query.toLowerCase()),
  );
  if (effectiveFilter === "Running") {
    filtered = filtered.filter((g) => active.some((w) => w.softwareId === g.softwareId));
  }
  if (effectiveFilter === "Recently played") {
    filtered = filtered
      .filter((g) => recent.some((w) => w.softwareId === g.softwareId))
      .sort(
        (a, b) =>
          recent.findIndex((w) => w.softwareId === a.softwareId) -
          recent.findIndex((w) => w.softwareId === b.softwareId),
      );
  }

  let emptyTitle = "No games published yet";
  let emptyBody = "Check back later once games are published to this front desk.";
  if (query) {
    emptyTitle = "No matching games";
    emptyBody = "Try another search term.";
  } else if (effectiveFilter === "Recently played") {
    emptyTitle = "No recently played games";
    emptyBody = "Games you launch will appear here.";
  }

  const gameCount = games?.length ?? 0;

  return (
    <div className="shelf-view">
      {(primary || featured) && (
        <section className={`shelf-hero ${primary ? "live" : "idle"}`}>
          <Cover
            className="cover--bleed"
            url={featured?.coverUrl}
            name={featured?.softwareName ?? primary?.softwareId ?? "Kumori"}
          />
          <div className="hero-inner">
            <div className="hero-copy">
              <div className="eyebrow">
                {primary ? (
                  <>
                    <span className={`live-dot live-dot--${workloadTone(primary)}`} />
                    {primary.streamReady && primary.state === "running"
                      ? "Running now · Stream ready"
                      : workloadLabel(primary)}
                  </>
                ) : (
                  <>
                    <Clock size={14} aria-hidden="true" />
                    {featuredLast
                      ? `Jump back in · Last played ${new Date(featuredLast.createdAt).toLocaleDateString()}`
                      : "Jump back in"}
                  </>
                )}
              </div>
              <h1>{featured?.softwareName ?? primary?.softwareId}</h1>
              {primary ? (
                <>
                  <ul className="hero-meta">
                    <li>
                      <Clock size={15} aria-hidden="true" />
                      Started {duration(primary.createdAt)} ago
                    </li>
                    <li>
                      <Monitor size={15} aria-hidden="true" />
                      {spec(primary)}
                    </li>
                    <li>
                      <HardDrive size={15} aria-hidden="true" />
                      Saves kept on stop
                    </li>
                  </ul>
                  <SessionActions
                    workload={primary}
                    error={error}
                    onNavigate={onNavigate}
                    onStop={() => setStopping(primary)}
                  />
                </>
              ) : (
                featured && (
                  <>
                    <p className="hero-description">
                      {featured.description ||
                        "Your next session is one click away. Your saves stay on the host."}
                    </p>
                    <div className="actions start hero-idle-actions">
                      <Button
                        disabled={!!error || task.busy || task.uncertain}
                        onClick={() =>
                          void task.run(async () => {
                            await launch(featured);
                            onRefresh();
                          })
                        }
                      >
                        <Play size={15} aria-hidden="true" />
                        Quick launch
                      </Button>
                      <Button
                        variant="secondary"
                        className="hero-secondary-btn"
                        onClick={() => onNavigate(`/games/${featured.softwareId}`)}
                      >
                        Details &amp; display
                      </Button>
                      <span className="hero-spec">
                        {featured.launchDefaults.width} × {featured.launchDefaults.height} ·{" "}
                        {featured.launchDefaults.fps} FPS
                      </span>
                    </div>
                  </>
                )
              )}
            </div>
            {active.length > 1 && (
              <div className="session-rail">
                {active.slice(1).map((w) => {
                  const railGame = games?.find((g) => g.softwareId === w.softwareId);
                  return (
                    <button key={w.workloadId} onClick={() => onNavigate(`/games/${w.softwareId}`)}>
                      <Cover
                        className="rail-thumb"
                        url={railGame?.coverUrl}
                        name={railGame?.softwareName ?? w.softwareId}
                      />
                      <span className="rail-meta">
                        <strong>{railGame?.softwareName ?? w.softwareId}</strong>
                        <small>
                          <span className={`status-dot status-dot--${workloadTone(w)}`} />
                          {workloadLabel(w)}
                        </small>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
      <ErrorNotice error={task.error} />
      {error && <Freshness error={error} updated={updated} onRefresh={onRefresh} />}
      <div className="library-heading">
        <div className="library-title">
          <h2>Library</h2>
          <small>
            {gameCount} {gameCount === 1 ? "game" : "games"}
          </small>
        </div>
        <div className="library-controls">
          {!error && <Freshness compact error="" updated={updated} onRefresh={onRefresh} />}
          <div className="filters">
            {["All", ...(active.length ? ["Running"] : []), "Recently played"].map((f) => (
              <Button
                key={f}
                variant={effectiveFilter === f ? "primary" : "secondary"}
                size="compact"
                aria-pressed={effectiveFilter === f}
                onClick={() => setFilter(f)}
              >
                {f}
              </Button>
            ))}
          </div>
        </div>
      </div>
      {!games && <Empty title="Loading your games">Fetching the published game library.</Empty>}
      {games && !filtered.length && <Empty title={emptyTitle}>{emptyBody}</Empty>}
      <div className="game-grid">
        {filtered.map((g) => {
          const current = active.find((w) => w.softwareId === g.softwareId);
          const last = recent.find((w) => w.softwareId === g.softwareId);
          return (
            <article className="game" key={g.softwareId}>
              <button
                className="tile-link"
                onClick={() => onNavigate(`/games/${g.softwareId}`)}
                aria-label={`Open details for ${g.softwareName}`}
              >
                <div className="tile-media">
                  <Cover url={g.coverUrl} name={g.softwareName} />
                  {current && (
                    <Badge className={`tile-badge badge--${workloadTone(current)}`}>
                      <span className={`status-dot status-dot--${workloadTone(current)}`} />
                      {workloadLabel(current)}
                    </Badge>
                  )}
                  {!current && !g.available && (
                    <Badge className="tile-badge badge--unavailable">Unavailable</Badge>
                  )}
                  <span className="tile-cta" aria-hidden="true">
                    Open details
                  </span>
                </div>
                <h3>{g.softwareName}</h3>
              </button>
              <small>{lastPlayedLabel(g, last)}</small>
            </article>
          );
        })}
      </div>
      {stopping && (
        <StopDialog
          name={
            games?.find((g) => g.softwareId === stopping.softwareId)?.softwareName ??
            stopping.softwareId
          }
          id={stopping.workloadId}
          onClose={() => setStopping(undefined)}
          onSubmitted={onRefresh}
        />
      )}
    </div>
  );
}

export function GameDetail({
  game,
  workloads,
  error,
  updated,
  onRefresh,
  onNavigate,
}: Omit<PlayerProps, "games"> & { game: Game }) {
  const task = useTask();
  const presets = [
    [1280, 720],
    [1920, 1080],
    [2560, 1440],
  ];
  const defaultPreset = presets.findIndex(
    ([w, h]) => w === game.launchDefaults.width && h === game.launchDefaults.height,
  );
  const [resolution, setResolution] = useState(defaultPreset < 0 ? 3 : defaultPreset);
  const [customWidth, setCustomWidth] = useState(String(game.launchDefaults.width));
  const [customHeight, setCustomHeight] = useState(String(game.launchDefaults.height));
  const [fps, setFPS] = useState(game.launchDefaults.fps);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || stopping) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      onNavigate("/");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onNavigate, stopping]);

  const sessions = [...(workloads ?? [])]
    .filter((w) => w.softwareId === game.softwareId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const current = sessions.find(activeWorkload);

  const selectedDisplay =
    resolution < 3
      ? { width: presets[resolution][0], height: presets[resolution][1], fps }
      : { width: Number(customWidth), height: Number(customHeight), fps };

  let statusBadgeClass = "badge--unavailable";
  if (current) statusBadgeClass = `badge--${workloadTone(current)}`;
  else if (game.available) statusBadgeClass = "badge--ready";

  let sessionFact = "Never played";
  if (current) sessionFact = duration(current.createdAt);
  else if (sessions[0]) sessionFact = new Date(sessions[0].createdAt).toLocaleDateString();

  return (
    <section className="game-detail">
      <div className="detail-banner">
        <Cover className="cover--bleed" url={game.coverUrl} name={game.softwareName} />
      </div>
      <div className="detail-columns">
        <div>
          <h1>{game.softwareName}</h1>
          <div className="chips">
            <Badge className={statusBadgeClass}>
              {current ? (
                <span className={`status-dot status-dot--${workloadTone(current)}`} />
              ) : (
                game.available && <Check size={13} aria-hidden="true" />
              )}
              {gameStatus(game, current)}
            </Badge>
            <Badge>Version {game.softwareVersion}</Badge>
          </div>
          {game.description && <p className="detail-description">{game.description}</p>}
          <dl className="game-facts">
            <div>
              <dt>{current ? "Current session" : "Last played"}</dt>
              <dd>{sessionFact}</dd>
            </div>
            <div>
              <dt>Total sessions</dt>
              <dd>{sessions.length}</dd>
            </div>
            <div>
              <dt>Saved data</dt>
              <dd>Kept on host</dd>
            </div>
          </dl>
          <div className="recent-sessions">
            <h2>Recent sessions</h2>
            {sessions.length > 0 ? (
              <div className="table-scroll">
                <table className="sessions-table">
                  <thead>
                    <tr>
                      <th>Started</th>
                      <th>Duration</th>
                      <th>Display</th>
                      <th>State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((w) => (
                      <tr key={w.workloadId}>
                        <td>{new Date(w.createdAt).toLocaleString()}</td>
                        <td>{sessionDuration(w)}</td>
                        <td>{spec(w)}</td>
                        <td className={`session-state session-state--${workloadTone(w)}`}>
                          {workloadLabel(w)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">No sessions yet.</p>
            )}
          </div>
        </div>
        <aside className={`launch-card ${current ? "active-session" : ""}`}>
          {current ? (
            <>
              <div className="eyebrow active-session-eyebrow">
                <span className={`live-dot live-dot--${workloadTone(current)}`} />
                {current.streamReady && current.state === "running"
                  ? "Active session · Stream ready"
                  : `Active session · ${workloadLabel(current)}`}
              </div>
              <div className="session-stats">
                <div>
                  <span>Display</span>
                  <strong>{spec(current)}</strong>
                </div>
                <div>
                  <span>Uptime</span>
                  <strong>{duration(current.createdAt)}</strong>
                </div>
              </div>
              <SessionActions
                workload={current}
                error={error}
                layout="stack"
                onNavigate={onNavigate}
                onStop={() => setStopping(true)}
              />
              <p className="muted card-footnote">
                <HardDrive size={14} aria-hidden="true" />
                <span>
                  Save inside the game before stopping. Display settings can be changed on your next
                  launch.
                </span>
              </p>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void task.run(async () => {
                  await launch(game, selectedDisplay);
                  onRefresh();
                });
              }}
            >
              <fieldset>
                <legend>Resolution</legend>
                <div className="segments">
                  <SlidingIndicator
                    activeKey={resolution}
                    className="tab-indicator tab-indicator--segment"
                  />
                  {["720p", "1080p", "1440p", "Custom"].map((label, i) => (
                    <button
                      type="button"
                      key={label}
                      aria-pressed={resolution === i}
                      onClick={() => {
                        setResolution(i);
                        if (i < 3) {
                          setCustomWidth(String(presets[i][0]));
                          setCustomHeight(String(presets[i][1]));
                        }
                      }}
                    >
                      {label}
                      {i === (defaultPreset < 0 ? 3 : defaultPreset) && <small>default</small>}
                    </button>
                  ))}
                </div>
              </fieldset>
              {resolution === 3 && (
                <div className="form-grid">
                  <Field
                    label="Width"
                    type="number"
                    required
                    min={320}
                    max={16384}
                    value={customWidth}
                    onChange={(e) => setCustomWidth(e.target.value)}
                  />
                  <Field
                    label="Height"
                    type="number"
                    required
                    min={240}
                    max={16384}
                    value={customHeight}
                    onChange={(e) => setCustomHeight(e.target.value)}
                  />
                </div>
              )}
              <fieldset>
                <legend>Frame rate</legend>
                <div className="segments">
                  <SlidingIndicator
                    activeKey={fps}
                    className="tab-indicator tab-indicator--segment"
                  />
                  {Array.from(new Set([30, 60, 120, game.launchDefaults.fps]))
                    .sort((a, b) => a - b)
                    .map((rate) => (
                      <button
                        type="button"
                        key={rate}
                        aria-pressed={fps === rate}
                        onClick={() => setFPS(rate)}
                      >
                        {rate}
                        {rate === game.launchDefaults.fps && <small>default</small>}
                      </button>
                    ))}
                </div>
              </fieldset>
              <ErrorNotice error={task.error} />
              <Button
                type="submit"
                disabled={!game.available || !!error || task.busy || task.uncertain}
              >
                <Play size={15} aria-hidden="true" />
                {task.busy ? "Submitting…" : `Play ${game.softwareName}`}
              </Button>
              <p className="muted card-footnote">
                <Monitor size={14} aria-hidden="true" />
                <span>Opens the stream once the game is ready. Saves stay on the host.</span>
              </p>
            </form>
          )}
        </aside>
      </div>
      <Freshness error={error} updated={updated} onRefresh={onRefresh} />
      {stopping && current && (
        <StopDialog
          name={game.softwareName}
          id={current.workloadId}
          onClose={() => setStopping(false)}
          onSubmitted={onRefresh}
        />
      )}
    </section>
  );
}
