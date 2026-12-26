import { Spinner } from "@kumori/ui";
import { Badge, Button, Notice } from "@kumori/ui";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  HardDrive,
  Monitor,
  Play,
  Search,
  Square,
} from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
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
      {(close) => (
        <>
          <ErrorNotice error={task.error} />
          <div className="actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap">
            <Button variant="secondary" onClick={close}>
              Keep running
            </Button>
            <Button
              loading={task.busy}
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
                  close();
                })
              }
            >
              Stop game
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

export const activeWorkload = (w: Workload) => !terminal(w.status) && !terminal(w.state ?? "");

function workloadLabel(w: Workload) {
  if (w.status === "pendingStop" || w.status === "recoveryFault")
    return (
      <>
        <span
          style={{ display: "inline-grid", width: "1em", height: "1em", marginInlineEnd: ".4em" }}
        >
          {w.status === "pendingStop" && <Spinner />}
        </span>
        {stateLabel(w.status)}
      </>
    );
  return (
    <>
      <span
        style={{ display: "inline-grid", width: "1em", height: "1em", marginInlineEnd: ".4em" }}
      >
        {["pending", "accepted", "preparing", "starting", "stopping"].includes(
          w.state ?? w.status ?? "",
        ) && <Spinner />}
      </span>
      {stateLabel(w.state ?? w.status)}
    </>
  );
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
      <div
        className={
          layout === "stack"
            ? "actions-stacked flex flex-col gap-2.5 [&_.k-button]:w-full [&_.k-button]:justify-center"
            : "actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap start"
        }
      >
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
          className={
            layout === "stack"
              ? "stop-session-btn [&:hover]:[background:color-mix(in_srgb,_var(--color-error)_22%,_var(--color-surface-raised))] [background:color-mix(in_srgb,_var(--color-error)_14%,_var(--color-surface-raised))] text-(--color-text) [border:1px_solid_color-mix(in_srgb,_var(--color-error)_32%,_transparent)]"
              : "hero-secondary-btn [&:hover]:[background:rgba(255,_255,_255,_0.22)] [&:hover]:[color:#fff] [background:rgba(255,_255,_255,_0.14)] [color:#f4f7f8] [border:1px_solid_rgba(255,_255,_255,_0.16)] [backdrop-filter:blur(8px)]"
          }
          disabled={workload.desired === "stopped" || workload.state === "stopping"}
          onClick={onStop}
        >
          <Square size={14} aria-hidden="true" />
          Stop game
        </Button>
      </div>
      {(disabledReason || layout === "row") && (
        <p
          aria-hidden={!disabledReason || undefined}
          className="muted stream-unavailable-note m-[10px_0_0] text-[0.8rem]"
        >
          {disabledReason}
        </p>
      )}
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
  refreshing?: boolean;
  onRefresh: () => void;
  onNavigate: (p: string) => void;
};

function LibraryPagination({
  page,
  pageCount,
  onPageChange,
}: {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav className="library-pagination" aria-label="Library pagination">
      <Button
        variant="secondary"
        aria-label="Previous page"
        disabled={page === 1}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft size={18} aria-hidden="true" />
      </Button>
      <span role="status">
        Page {page} of {pageCount}
      </span>
      <Button
        variant="secondary"
        aria-label="Next page"
        disabled={page === pageCount}
        onClick={() => onPageChange(page + 1)}
      >
        <ChevronRight size={18} aria-hidden="true" />
      </Button>
    </nav>
  );
}

export function Library({
  games,
  workloads,
  query,
  librarySearch,
  searchRef,
  onQueryChange,
  error,
  updated,
  refreshing,
  onRefresh,
  onNavigate,
}: PlayerProps & {
  query: string;
  librarySearch: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  onQueryChange: (query: string) => void;
}) {
  const [filter, setFilter] = useState("All");
  const [pagination, setPagination] = useState({ page: 1, query: "", filter: "All" });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [stopping, setStopping] = useState<Workload>();
  const task = useTask();

  const recent = [...(workloads ?? [])].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  const active = recent.filter(activeWorkload);
  const effectiveFilter = filter === "Running" && !active.length ? "All" : filter;
  useEffect(() => {
    setPagination({ page: 1, query, filter: effectiveFilter });
  }, [query, effectiveFilter]);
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

  const pageSize = librarySearch ? 12 : 20;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const sameCriteria = pagination.query === query && pagination.filter === effectiveFilter;
  const page = Math.min(sameCriteria ? pagination.page : 1, pageCount);
  const visibleGames = filtered.slice((page - 1) * pageSize, page * pageSize);
  const changePage = (nextPage: number) => {
    setPagination({ page: nextPage, query, filter: effectiveFilter });
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.scrollIntoView({ block: "start" });
  };

  let emptyTitle = "No games published yet";
  let emptyBody = "Check back later once games are published to this front desk.";
  if (query) {
    emptyTitle = "No matching games";
    emptyBody = "Try another search term.";
  } else if (effectiveFilter === "Recently played") {
    emptyTitle = "No recently played games";
    emptyBody = "Games you launch will appear here.";
  }

  const libraryFilters = (
    <div className="filters flex gap-1.5 [&_button]:rounded-[999px] max-[700px]:flex-wrap">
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
  );

  return (
    <div className="shelf-view [&_>_.library-heading]:[animation:view-enter_var(--duration-normal)_var(--ease-out)] [&_>_.empty]:[animation:view-enter_var(--duration-normal)_var(--ease-out)] [&_>_.freshness]:[animation:view-enter_var(--duration-normal)_var(--ease-out)]">
      {(primary || featured) && (
        <section
          className={`shelf-hero relative isolate m-[0_0_28px] p-[112px_0_36px] min-h-104.5 overflow-hidden [color:#fff] [background:#132830] [&_>_.cover]:absolute [&_>_.cover]:inset-0 [&_>_.cover]:z-[-2] [&_>_.cover]:[animation:detail-banner-fade_var(--duration-normal)_var(--ease-out)] [&_.hero-inner]:[animation:view-enter_var(--duration-normal)_var(--ease-out)] [&_>_.cover]:h-[var(--hero-art-height)] [&_h1]:[color:#fff] [&_h1]:text-[clamp(2.4rem,_4.6vw,_3.8rem)] [&_h1]:m-[12px_0_14px] [&_.stream-unavailable-note]:[color:rgba(214,_225,_230,_0.82)] max-[1100px]:m-[0_0_24px] max-[1100px]:p-[104px_0_36px] max-[700px]:m-[0_0_20px] max-[700px]:p-[148px_0_28px] max-[700px]:min-h-90 ${primary ? "live" : "idle"}`}
        >
          <Cover
            className="cover--bleed [&]:w-full [&]:h-full [&]:[aspect-ratio:auto] [&]:rounded-none"
            url={featured?.coverUrl}
            name={featured?.softwareName ?? primary?.softwareId ?? "Kumori"}
          />
          <div className="hero-inner flex items-end justify-between gap-8 max-[1100px]:flex-col max-[1100px]:items-start">
            <div className="hero-copy max-w-170">
              <div className="eyebrow inline-flex items-center gap-[9px] uppercase tracking-[0.08em] text-[0.76rem] font-bold [color:#d6e1e6]">
                {primary ? (
                  <>
                    <span
                      className={`live-dot inline-block w-2 h-2 rounded-[50%] bg-(--color-status-running-dot) [box-shadow:0_0_0_4px_color-mix(in_srgb,_var(--color-status-running-dot)_22%,_transparent)] [animation:breathe_2s_infinite] live-dot--${workloadTone(primary)}`}
                    />
                    {primary.streamReady && primary.state === "running"
                      ? "Running now · Stream ready"
                      : workloadLabel(primary)}
                  </>
                ) : (
                  <>
                    <Clock size={14} aria-hidden="true" />
                    Jump back in
                  </>
                )}
              </div>
              <h1>
                {featured ? (
                  <a
                    className="hero-game-link"
                    href={`/games/${featured.softwareId}`}
                    onClick={(event) => {
                      if (
                        event.button !== 0 ||
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey
                      )
                        return;
                      event.preventDefault();
                      onNavigate(`/games/${featured.softwareId}`);
                    }}
                  >
                    {featured.softwareName}
                    <ChevronRight aria-hidden="true" />
                  </a>
                ) : (
                  primary?.softwareId
                )}
              </h1>
              {primary ? (
                <>
                  <ul className="hero-meta [list-style:none] flex flex-wrap gap-[10px_22px] m-0 p-0 [color:#d6e1e6] text-[0.88rem] [&_li]:inline-flex [&_li]:items-center [&_li]:gap-[7px]">
                    <li>
                      <Clock size={15} aria-hidden="true" />
                      Started {duration(primary.createdAt)} ago
                    </li>
                    <li>
                      <Monitor size={15} aria-hidden="true" />
                      {spec(primary)}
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
                    <ul className="hero-meta [list-style:none] flex flex-wrap gap-[10px_22px] m-0 p-0 [color:#d6e1e6] text-[0.88rem] [&_li]:inline-flex [&_li]:items-center [&_li]:gap-[7px]">
                      <li>
                        <Clock size={15} aria-hidden="true" />
                        {featuredLast
                          ? `Last played ${new Date(featuredLast.createdAt).toLocaleDateString()}`
                          : "Never played"}
                      </li>
                      <li>
                        <Monitor size={15} aria-hidden="true" />
                        {spec({ display: featured.launchDefaults })}
                      </li>
                    </ul>
                    <div className="actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap start hero-idle-actions items-center">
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
                    </div>
                    <p
                      aria-hidden="true"
                      className="stream-unavailable-note m-[10px_0_0] text-[0.8rem]"
                    />
                  </>
                )
              )}
            </div>
            {active.length > 1 && (
              <div className="session-rail [&_button:hover]:[transform:translateX(-2px)] [&_button:hover]:[background:rgba(28,_42,_48,_0.92)] [&_button:hover]:[border-color:rgba(255,_255,_255,_0.28)] [&_button:focus-visible]:[transform:translateX(-2px)] [&_button:focus-visible]:[background:rgba(28,_42,_48,_0.92)] [&_button:focus-visible]:[border-color:rgba(255,_255,_255,_0.28)] [&_button:active]:[transform:translateX(-1px)_scale(0.985)] grid gap-2.5 max-h-50 overflow-auto p-[2px_2px_2px_4px] shrink-0 [&_button]:flex [&_button]:items-center [&_button]:gap-3 [&_button]:w-70 [&_button]:text-left [&_button]:[border:1px_solid_rgba(255,_255,_255,_0.14)] [&_button]:p-[10px_12px] [&_button]:rounded-[14px] [&_button]:[background:rgba(18,_26,_30,_0.78)] [&_button]:[backdrop-filter:blur(12px)] [&_button]:[color:#fff] [&_button]:cursor-pointer [&_button]:[transition:transform_var(--duration-fast)_var(--ease-out),_background-color_var(--duration-fast)_var(--ease-out),_border-color_var(--duration-fast)_var(--ease-out)] max-[700px]:w-full max-[700px]:[&_button]:w-full">
                {active.slice(1).map((w) => {
                  const railGame = games?.find((g) => g.softwareId === w.softwareId);
                  return (
                    <button key={w.workloadId} onClick={() => onNavigate(`/games/${w.softwareId}`)}>
                      <Cover
                        className="rail-thumb [&.rail-thumb]:w-16 [&.rail-thumb]:h-9 [&.rail-thumb]:rounded-[8px] [&.rail-thumb]:shrink-0 [&_>_span]:text-[0.75rem] [&_>_span]:p-[0_4px]"
                        url={railGame?.coverUrl}
                        name={railGame?.softwareName ?? w.softwareId}
                      />
                      <span className="rail-meta min-w-0 [&_strong]:block [&_strong]:text-[0.88rem] [&_strong]:whitespace-nowrap [&_strong]:overflow-hidden [&_strong]:text-ellipsis [&_small]:inline-flex [&_small]:items-center [&_small]:gap-1.5 [&_small]:[color:#cbd5d9] [&_small]:text-[0.78rem]">
                        <strong>{railGame?.softwareName ?? w.softwareId}</strong>
                        <small>
                          <span
                            className={`status-dot inline-block w-[7px] h-[7px] rounded-[50%] [background:currentColor] shrink-0 status-dot--${workloadTone(w)}`}
                          />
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
      {error && (
        <Freshness refreshing={refreshing} error={error} updated={updated} onRefresh={onRefresh} />
      )}
      <div className="library-heading flex items-center justify-between flex-wrap gap-4 m-[20px_0_22px]">
        <div className="library-title flex items-baseline gap-3 [&_h2]:m-0">
          <h2 ref={headingRef} tabIndex={-1}>
            Library
          </h2>
        </div>
        <div className="library-controls flex items-center flex-wrap gap-3.5">
          {!error && (
            <Freshness
              refreshing={refreshing}
              compact
              error=""
              updated={updated}
              onRefresh={onRefresh}
            />
          )}
          {!librarySearch && libraryFilters}
        </div>
      </div>

      {librarySearch && (
        <div className="library-sticky-controls">
          {libraryFilters}
          <div className="library-search-row">
            <label className="library-search">
              <Search size={18} aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                aria-label="Search games"
                placeholder="Search games"
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
              />
            </label>
          </div>
        </div>
      )}
      {!games && (
        <Empty loading title="Loading your games">
          Fetching the published game library.
        </Empty>
      )}
      {games && !filtered.length && <Empty title={emptyTitle}>{emptyBody}</Empty>}
      <div className="game-grid [&_.game:nth-child(2)]:[animation-delay:20ms] [&_.game:nth-child(3)]:[animation-delay:40ms] [&_.game:nth-child(4)]:[animation-delay:60ms] [&_.game:nth-child(5)]:[animation-delay:80ms] [&_.game:nth-child(6)]:[animation-delay:100ms] [&_.game:nth-child(7)]:[animation-delay:120ms] [&_.game:nth-child(8)]:[animation-delay:140ms] [&_.game:nth-child(9)]:[animation-delay:160ms] [&_.game:nth-child(n_+_10)]:[animation-delay:180ms] grid grid-cols-[repeat(4,_minmax(0,_1fr))] gap-[28px_22px] max-[1100px]:grid-cols-[repeat(2,_minmax(0,_1fr))] max-[700px]:grid-cols-[repeat(2,_minmax(0,_1fr))] max-[700px]:gap-[18px_12px]">
        {visibleGames.map((g) => {
          const current = active.find((w) => w.softwareId === g.softwareId);
          const last = recent.find((w) => w.softwareId === g.softwareId);
          return (
            <article
              className="game min-w-0 [animation:view-enter_var(--duration-normal)_var(--ease-out)_backwards]"
              key={g.softwareId}
            >
              <button
                className="tile-link [&:hover_.cover_img]:[transform:scale(1.03)] [&:hover_.tile-media]:[transform:translateY(-2px)] [&:hover_.tile-media]:border-(--color-primary) [&:hover_.tile-media]:[box-shadow:0_8px_20px_rgb(0_0_0_/_12%),_0_0_0_2px_color-mix(in_srgb,_var(--color-primary)_30%,_transparent)] [&:focus-visible_.tile-media]:[transform:translateY(-2px)] [&:focus-visible_.tile-media]:border-(--color-primary) [&:focus-visible_.tile-media]:[box-shadow:0_8px_20px_rgb(0_0_0_/_12%),_0_0_0_2px_color-mix(in_srgb,_var(--color-primary)_30%,_transparent)] [&:active_.tile-media]:[transform:scale(0.985)] [&:hover_.tile-cta]:opacity-100 [&:hover_.tile-cta]:[transform:translateY(0)] [&:focus-visible_.tile-cta]:opacity-100 [&:focus-visible_.tile-cta]:[transform:translateY(0)] block w-full [border:0] p-0 text-left bg-transparent [color:inherit] cursor-pointer [&_h3]:m-[12px_2px_2px]"
                onClick={() => onNavigate(`/games/${g.softwareId}`)}
                aria-label={`Open details for ${g.softwareName}`}
              >
                <div className="tile-media relative rounded-[14px] overflow-hidden [border:1px_solid_var(--color-border)] [transition:transform_var(--duration-fast)_var(--ease-out),_border-color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out)] [&_.cover]:rounded-none">
                  <Cover url={g.coverUrl} name={g.softwareName} />
                  {current && (
                    <Badge
                      className={`tile-badge absolute top-2.5 left-2.5 badge--${workloadTone(current)}`}
                    >
                      <span
                        className={`status-dot inline-block w-[7px] h-[7px] rounded-[50%] [background:currentColor] shrink-0 status-dot--${workloadTone(current)}`}
                      />
                      {workloadLabel(current)}
                    </Badge>
                  )}
                  {!current && !g.available && (
                    <Badge className="tile-badge absolute top-2.5 left-2.5 badge--unavailable">
                      Unavailable
                    </Badge>
                  )}
                  <span
                    className="tile-cta absolute right-2.5 bottom-2.5 p-[6px_12px] rounded-[8px] bg-(--color-primary) text-(--color-on-primary) text-[0.78rem] font-[650] [opacity:0] [transform:translateY(4px)] [transition:opacity_var(--duration-fast)_var(--ease-out),_transform_var(--duration-fast)_var(--ease-out)]"
                    aria-hidden="true"
                  >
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
      <LibraryPagination page={page} pageCount={pageCount} onPageChange={changePage} />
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
  games,
  workloads,
  error,
  updated,
  refreshing,
  onRefresh,
  onNavigate,
}: PlayerProps & { game: Game }) {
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
  const previousVersion = sessions[0]?.softwareVersion;
  const versionChanged = !!previousVersion && previousVersion !== game.softwareVersion;
  const otherActive = (workloads ?? []).find(
    (workload) => activeWorkload(workload) && workload.softwareId !== game.softwareId,
  );
  const otherGameName =
    games?.find((g) => g.softwareId === otherActive?.softwareId)?.softwareName ??
    otherActive?.softwareId;
  const otherActiveStopping =
    !!otherActive &&
    (otherActive.desired === "stopped" ||
      otherActive.status === "pendingStop" ||
      otherActive.state === "stopping");
  const otherActiveMessage = otherActiveStopping
    ? `${otherGameName} is stopping. Wait for it to finish before starting another game.`
    : `Please stop ${otherGameName} first before starting another game.`;
  const otherActiveActionLabel = otherActiveStopping
    ? `Stopping ${otherGameName}…`
    : `Stop ${otherGameName}`;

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
    <section className="game-detail relative p-[250px_0_40px] isolate [&_>_.freshness]:[animation:view-enter_var(--duration-normal)_var(--ease-out)_60ms_backwards] [&_h1]:text-[clamp(2.4rem,_4.8vw,_3.8rem)] [&_h1]:mb-3.5 [&_.form-grid]:grid-cols-[1fr_1fr] max-[700px]:p-[168px_0_24px]">
      <div className="detail-banner [&_>_.cover_img]:[animation:detail-banner-scale_var(--duration-enter,_280ms)_var(--ease-out)] [&_>_.cover_>_span]:[animation:detail-banner-scale_var(--duration-enter,_280ms)_var(--ease-out)] [&_>_.cover]:h-[var(--hero-art-height)] absolute top-0 left-0 right-0 h-102.5 overflow-hidden z-[-1] [&_>_.cover]:[animation:detail-banner-fade_var(--duration-normal)_var(--ease-out)] max-[1100px]:left-0 max-[1100px]:right-0 max-[700px]:left-0 max-[700px]:right-0 max-[700px]:h-70">
        <Cover
          className="cover--bleed [&]:w-full [&]:h-full [&]:[aspect-ratio:auto] [&]:rounded-none"
          url={game.coverUrl}
          name={game.softwareName}
        />
      </div>
      <div className="detail-columns grid grid-cols-[minmax(0,_1.55fr)_minmax(320px,_400px)] gap-14 items-start [&_>_div]:[animation:view-enter_var(--duration-normal)_var(--ease-out)_backwards] [&_>_.launch-card]:[animation:view-enter_var(--duration-normal)_var(--ease-out)_40ms_backwards] max-[1100px]:grid-cols-[1fr] max-[1100px]:gap-7">
        <div className="detail-summary">
          <Button variant="secondary" className="mb-4" onClick={() => onNavigate("/")}>
            <ArrowLeft size={15} aria-hidden="true" />
            Back to library
          </Button>
          <h1>{game.softwareName}</h1>
          <div className="chips flex flex-wrap gap-2 m-[0_0_20px]">
            <Badge className={statusBadgeClass}>
              {current ? (
                <span
                  className={`status-dot inline-block w-[7px] h-[7px] rounded-[50%] [background:currentColor] shrink-0 status-dot--${workloadTone(current)}`}
                />
              ) : (
                game.available && <Check size={13} aria-hidden="true" />
              )}
              {gameStatus(game, current)}
            </Badge>
            <Badge>Version {game.softwareVersion}</Badge>
          </div>
          {game.description && (
            <p className="detail-description text-(--color-text-secondary) text-[0.96rem] max-w-[58ch]">
              {game.description}
            </p>
          )}
          <dl className="game-facts flex flex-wrap gap-[24px_44px] m-[28px_0_32px] [&_dt]:text-[0.78rem] [&_dt]:text-(--color-text-secondary) [&_dd]:m-[6px_0_0] [&_dd]:text-[1rem] [&_dd]:font-bold [&_dd]:text-(--color-heading)">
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
        </div>
        <aside
          className={`launch-card bg-(--color-surface-raised) [border:1px_solid_var(--color-border)] rounded-[var(--radius-card)] p-6.5 [box-shadow:var(--shadow-card)] [&_fieldset]:[border:0] [&_fieldset]:p-0 [&_fieldset]:m-[0_0_22px] [&_legend]:text-[0.84rem] [&_legend]:font-semibold [&_legend]:text-(--color-text-secondary) [&_legend]:mb-2.5 ${current ? "active-session [&.active-session]:[border-color:color-mix(in_srgb,_var(--color-primary)_65%,_var(--color-border))]" : ""}`}
        >
          {current ? (
            <>
              <div className="eyebrow inline-flex items-center gap-[9px] uppercase tracking-[0.08em] text-[0.76rem] font-bold [color:#d6e1e6] active-session-eyebrow text-(--color-text-secondary) mb-4">
                <span
                  className={`live-dot inline-block w-2 h-2 rounded-[50%] bg-(--color-status-running-dot) [box-shadow:0_0_0_4px_color-mix(in_srgb,_var(--color-status-running-dot)_22%,_transparent)] [animation:breathe_2s_infinite] live-dot--${workloadTone(current)}`}
                />
                <span>
                  Active session ·{" "}
                  {current.streamReady && current.state === "running"
                    ? "Stream ready"
                    : workloadLabel(current)}
                </span>
              </div>
              <div className="session-stats grid grid-cols-[1fr_auto] gap-4 p-[14px_16px] rounded-[12px] bg-(--color-canvas) mb-5 [&_span]:block [&_span]:text-[0.74rem] [&_span]:text-(--color-text-secondary) [&_span]:mb-1 [&_strong]:text-[0.9rem] [&_strong]:text-(--color-heading)">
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
              <p className="muted card-footnote [&.card-footnote]:flex [&.card-footnote]:items-start [&.card-footnote]:gap-2 [&.card-footnote]:m-[16px_0_0] [&.card-footnote]:text-[0.8rem] [&_svg]:shrink-0 [&_svg]:mt-0.5">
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
                if (otherActive) return;
                void task.run(async () => {
                  await launch(game, selectedDisplay);
                  onRefresh();
                });
              }}
            >
              <fieldset>
                <legend>Resolution</legend>
                <div className="segments [&_button:hover:not([aria-pressed='true'])]:text-(--color-text) [&_button:hover:not([aria-pressed='true'])]:[background:color-mix(in_srgb,_var(--color-surface-raised)_55%,_transparent)] [&_button:active]:[transform:scale(0.97)] [&_button[aria-pressed='true']]:bg-(--color-surface-raised) [&_button[aria-pressed='true']]:text-(--color-heading) [&_button[aria-pressed='true']]:[box-shadow:0_1px_3px_rgba(0,_0,_0,_0.12)] relative isolate flex p-1 gap-1 rounded-[12px] bg-(--color-surface-muted) [&_button]:relative [&_button]:z-[1] [&_button]:[flex:1] [&_button]:[border:0] [&_button]:bg-transparent [&_button]:text-(--color-text-secondary) [&_button]:p-[10px_4px] [&_button]:rounded-[9px] [&_button]:text-[0.88rem] [&_button]:font-semibold [&_button]:cursor-pointer [&_button]:[transition:background-color_var(--duration-fast)_var(--ease-out),_border-color_var(--duration-fast)_var(--ease-out),_color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out),_transform_var(--duration-fast)_var(--ease-out)] [&_small]:block [&_small]:text-[0.7rem] [&_small]:font-medium">
                  <SlidingIndicator
                    activeKey={resolution}
                    className="tab-indicator [&[data-animated='true']]:[transition:transform_var(--duration-normal)_var(--ease-out),_width_var(--duration-normal)_var(--ease-out),_height_var(--duration-normal)_var(--ease-out),_background-color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out)] absolute top-0 left-0 z-0 pointer-events-none [will-change:transform,_width,_height] tab-indicator--segment [&.tab-indicator--segment]:rounded-[9px] [&.tab-indicator--segment]:bg-(--color-surface-raised) [&.tab-indicator--segment]:[box-shadow:0_1px_3px_rgba(0,_0,_0,_0.12)]"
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
                <div className="form-grid grid grid-cols-[repeat(3,_minmax(0,_1fr))] gap-3.5">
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
                <div className="segments [&_button:hover:not([aria-pressed='true'])]:text-(--color-text) [&_button:hover:not([aria-pressed='true'])]:[background:color-mix(in_srgb,_var(--color-surface-raised)_55%,_transparent)] [&_button:active]:[transform:scale(0.97)] [&_button[aria-pressed='true']]:bg-(--color-surface-raised) [&_button[aria-pressed='true']]:text-(--color-heading) [&_button[aria-pressed='true']]:[box-shadow:0_1px_3px_rgba(0,_0,_0,_0.12)] relative isolate flex p-1 gap-1 rounded-[12px] bg-(--color-surface-muted) [&_button]:relative [&_button]:z-[1] [&_button]:[flex:1] [&_button]:[border:0] [&_button]:bg-transparent [&_button]:text-(--color-text-secondary) [&_button]:p-[10px_4px] [&_button]:rounded-[9px] [&_button]:text-[0.88rem] [&_button]:font-semibold [&_button]:cursor-pointer [&_button]:[transition:background-color_var(--duration-fast)_var(--ease-out),_border-color_var(--duration-fast)_var(--ease-out),_color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out),_transform_var(--duration-fast)_var(--ease-out)] [&_small]:block [&_small]:text-[0.7rem] [&_small]:font-medium">
                  <SlidingIndicator
                    activeKey={fps}
                    className="tab-indicator [&[data-animated='true']]:[transition:transform_var(--duration-normal)_var(--ease-out),_width_var(--duration-normal)_var(--ease-out),_height_var(--duration-normal)_var(--ease-out),_background-color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out)] absolute top-0 left-0 z-0 pointer-events-none [will-change:transform,_width,_height] tab-indicator--segment [&.tab-indicator--segment]:rounded-[9px] [&.tab-indicator--segment]:bg-(--color-surface-raised) [&.tab-indicator--segment]:[box-shadow:0_1px_3px_rgba(0,_0,_0,_0.12)]"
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
              {otherActive && (
                <Notice variant="warning" role="status" className="active-game-warning">
                  <p>{otherActiveMessage}</p>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={otherActiveStopping || task.busy || task.uncertain}
                    onClick={() =>
                      void task.run(async () => {
                        await mutate(
                          `/api/v1/workloads/${encodeURIComponent(otherActive.workloadId)}/stop`,
                          {},
                          `Stop ${otherGameName}`,
                        );
                        onRefresh();
                      })
                    }
                  >
                    {otherActiveActionLabel}
                  </Button>
                </Notice>
              )}
              {versionChanged && (
                <Notice variant="warning" role="status">
                  This version ({game.softwareVersion}) shares your existing saves from version{" "}
                  {previousVersion}. Back up important saves before continuing; compatibility is not
                  guaranteed. Saves are not automatically migrated.
                </Notice>
              )}
              <ErrorNotice error={task.error} />
              <Button
                loading={task.busy}
                type="submit"
                disabled={
                  !!otherActive || !game.available || !!error || task.busy || task.uncertain
                }
              >
                <Play size={15} aria-hidden="true" />
                Play game
              </Button>
            </form>
          )}
        </aside>
        <div className="recent-sessions pt-6 [border-top:1px_solid_var(--color-border)] [&_h2]:[font-family:var(--font-body,_'Manrope',_sans-serif)] [&_h2]:text-[0.75rem] [&_h2]:font-bold [&_h2]:uppercase [&_h2]:tracking-[0.08em] [&_h2]:text-(--color-text-secondary) [&_h2]:mb-3.5">
          <h2>Recent sessions</h2>
          {sessions.length > 0 ? (
            <div className="table-scroll overflow-auto">
              <table className="sessions-table [&_tbody_tr]:[transition:background-color_var(--duration-fast)_var(--ease-out)] [&_tbody_tr:hover]:[background-color:color-mix(in_srgb,_var(--color-secondary)_55%,_transparent)] w-full [border-collapse:collapse] text-[0.85rem] [&_thead]:absolute [&_thead]:w-[1px] [&_thead]:h-[1px] [&_thead]:overflow-hidden [&_thead]:[clip:rect(0,_0,_0,_0)] [&_td]:p-[13px_10px] [&_td]:[border-bottom:1px_solid_var(--color-border)] [&_td]:text-(--color-text-secondary) [&_td:first-child]:text-(--color-text) [&_td:first-child]:font-medium">
                <thead>
                  <tr>
                    <th>Started</th>
                    <th>Duration</th>
                    <th>Display</th>
                    <th>State</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.slice(0, 5).map((w) => (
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
      <Freshness refreshing={refreshing} error={error} updated={updated} onRefresh={onRefresh} />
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
