import {
  Badge,
  Brand,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Notice,
  ThemeToggle,
} from "@kumori/ui";
import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  Cpu,
  HardDrive,
  KeyRound,
  LayoutGrid,
  Library as LibraryIcon,
  LogOut,
  MemoryStick,
  Monitor,
  MoreHorizontal,
  Plus,
  Server,
  Shield,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { api, mutate, usePoll } from "./api";
import {
  age,
  bytes,
  Cover,
  Empty,
  ErrorNotice,
  Field,
  Freshness,
  humanCheckName,
  Modal,
  SelectField,
  SlidingIndicator,
  stateLabel,
  stateTone,
  terminal,
  useTask,
} from "./common";
import { StopDialog } from "./Player";
import type { Account, Authority, Game, Intent, ObservedWorkload, Session } from "./types";

function AdminLaunchDialog({
  game,
  onClose,
  onSubmitted,
}: {
  game: Game;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const task = useTask();
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [fps, setFPS] = useState("");
  const [account, setAccount] = useState("");
  const accounts = usePoll<Account[]>("/api/v1/admin/accounts", 30000);
  const authority = usePoll<Authority>("/api/v1/admin/authority", 30000);
  return (
    <Modal
      title={`Launch ${game.softwareName}`}
      description={`Version ${game.softwareVersion}. Display settings apply to this launch; blank fields use the game defaults.`}
      onClose={onClose}
    >
      {(close) => (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void task.run(async () => {
                const display = {
                  ...(width ? { width: Number(width) } : {}),
                  ...(height ? { height: Number(height) } : {}),
                  ...(fps ? { fps: Number(fps) } : {}),
                };
                const body = {
                  softwareId: game.softwareId,
                  softwareVersion: game.softwareVersion,
                  catalogRevision: authority.data?.observation.catalogStatus.revision,
                  ...(Object.keys(display).length ? { display } : {}),
                  accountId: account,
                };
                await mutate("/api/v1/admin/play", body, `Launch ${game.softwareName}`);
                onSubmitted();
                close();
              });
            }}
          >
            <SelectField
              label="Account"
              value={account}
              required
              onChange={(e) => setAccount(e.target.value)}
            >
              <option value="">Choose an account</option>
              {accounts.data
                ?.filter((a) => a.enabled)
                .map((a) => (
                  <option key={a.accountId} value={a.accountId}>
                    {a.username}
                  </option>
                ))}
            </SelectField>
            <div className="form-grid grid grid-cols-[repeat(3,_minmax(0,_1fr))] gap-3.5">
              <Field
                label="Width"
                name="width"
                type="number"
                min={320}
                max={16384}
                placeholder={String(game.launchDefaults.width)}
                value={width}
                onChange={(e) => setWidth(e.target.value)}
              />
              <Field
                label="Height"
                name="height"
                type="number"
                min={240}
                max={16384}
                placeholder={String(game.launchDefaults.height)}
                value={height}
                onChange={(e) => setHeight(e.target.value)}
              />
              <Field
                label="Frame rate"
                name="fps"
                type="number"
                min={1}
                max={240}
                placeholder={String(game.launchDefaults.fps)}
                value={fps}
                onChange={(e) => setFPS(e.target.value)}
              />
            </div>
            <p className="muted">
              Default: {game.launchDefaults.width} × {game.launchDefaults.height} ·{" "}
              {game.launchDefaults.fps} FPS. Saved game data is retained between launches.
            </p>
            <ErrorNotice error={task.error} />
            <div className="actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap">
              <Button type="button" variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button
                loading={task.busy}
                type="submit"
                disabled={task.busy || task.uncertain || !account || !authority.data?.ready}
              >
                Launch game
              </Button>
            </div>
          </form>
        </>
      )}
    </Modal>
  );
}

function AdminHeader({
  title,
  subtitle,
  error,
  updated,
  refreshing,
  onRefresh,
  action,
}: {
  title: string;
  subtitle?: string;
  error: string;
  updated?: Date;
  refreshing?: boolean;
  onRefresh: () => void;
  action?: ReactNode;
}) {
  return (
    <>
      <div className="admin-topbar flex items-start justify-between gap-5 mb-5.5 [&_h1]:text-[2.1rem] [&_h1]:mb-1 max-[700px]:flex-col max-[700px]:gap-3">
        <div>
          <h1>{title}</h1>
          {subtitle && (
            <p className="admin-subtitle text-(--color-text-secondary) text-[0.9rem] mb-0">
              {subtitle}
            </p>
          )}
        </div>
        <div className="admin-topbar-tools flex items-center gap-3 flex-wrap">
          {!error && (
            <Freshness
              refreshing={refreshing}
              compact
              error=""
              updated={updated}
              onRefresh={onRefresh}
            />
          )}
          {action}
          <ThemeToggle iconOnly />
        </div>
      </div>
      {error && (
        <Freshness refreshing={refreshing} error={error} updated={updated} onRefresh={onRefresh} />
      )}
    </>
  );
}

export function Administration({
  path,
  games,
  session,
  onNavigate,
  onSignOut,
}: {
  path: string;
  games?: Game[];
  session: Session;
  onNavigate: (p: string) => void;
  onSignOut: () => Promise<void>;
}) {
  const sections = [
    { url: "/admin", label: "Overview", icon: <LayoutGrid size={16} aria-hidden="true" /> },
    { url: "/admin/workloads", label: "Sessions", icon: <Activity size={16} aria-hidden="true" /> },
    { url: "/admin/accounts", label: "Accounts", icon: <Users size={16} aria-hidden="true" /> },
    { url: "/admin/authority", label: "Backend", icon: <Server size={16} aria-hidden="true" /> },
  ];
  let content;
  if (path === "/admin") content = <Overview games={games} onNavigate={onNavigate} />;
  else if (path === "/admin/accounts") content = <Accounts />;
  else if (path === "/admin/authority") content = <Backend />;
  else if (path === "/admin/workloads") content = <AdminWorkloads games={games} />;
  else content = <Empty title="Page not found">Choose an administration section.</Empty>;

  return (
    <div className="admin-layout grid grid-cols-[232px_minmax(0,_1fr)] min-h-[100svh] max-[1100px]:grid-cols-[196px_minmax(0,_1fr)] max-[700px]:block">
      <aside className="admin-sidebar [&_nav_a]:relative [&_nav_a]:z-1 [&_nav_a]:flex [&_nav_a]:items-center [&_nav_a]:[gap:10px] [&_nav_a]:[padding:10px_12px] [&_nav_a]:text-[0.88rem] [&_nav_a]:no-underline [&_nav_a]:[border-radius:10px] [&_nav_a]:text-(--color-text-secondary) [&_nav_a]:font-semibold [&_nav_a]:[transition:background-color_var(--duration-fast)_var(--ease-out),_border-color_var(--duration-fast)_var(--ease-out),_color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out)] [&_nav_a:hover]:bg-(--color-secondary) [&_nav_a:hover]:text-(--color-text) [&_nav_a[aria-current='page']]:bg-(--color-primary) [&_nav_a[aria-current='page']]:text-(--color-on-primary) sticky top-0 h-[100svh] [border-right:1px_solid_var(--color-border)] bg-(--color-canvas) p-[22px_14px_16px] flex flex-col [&_.k-brand]:p-[0_10px] [&_.k-brand]:text-[1.55rem] [&_.k-brand]:mb-6 [&_.k-brand]:text-(--color-heading) [&_nav]:relative [&_nav]:isolate [&_nav]:flex [&_nav]:flex-col [&_nav]:gap-1 max-[700px]:static max-[700px]:h-auto max-[700px]:[border-right:0] max-[700px]:[border-bottom:1px_solid_var(--color-border)] max-[700px]:p-4 max-[700px]:[&_.k-brand]:mb-3.5 max-[700px]:[&_nav]:flex-row max-[700px]:[&_nav]:flex-wrap max-[700px]:[&_nav]:gap-1">
        <Brand
          onClick={(e) => {
            e.preventDefault();
            onNavigate("/");
          }}
        />
        <span className="admin-nav-heading block p-[0_10px] mb-2 text-[0.7rem] font-bold tracking-[0.08em] uppercase text-(--color-text-secondary)">
          Operate
        </span>
        <nav aria-label="Administration">
          <SlidingIndicator
            activeKey={path}
            className="tab-indicator [&[data-animated='true']]:[transition:transform_var(--duration-normal)_var(--ease-out),_width_var(--duration-normal)_var(--ease-out),_height_var(--duration-normal)_var(--ease-out),_background-color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out)] absolute top-0 left-0 z-0 pointer-events-none [will-change:transform,_width,_height] tab-indicator--admin [&.tab-indicator--admin]:rounded-[10px] [&.tab-indicator--admin]:bg-(--color-primary)"
          />
          {sections.map(({ url, label, icon }) => (
            <a
              href={url}
              aria-current={path === url ? "page" : undefined}
              key={url}
              onClick={(e) => {
                if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
                  e.preventDefault();
                  onNavigate(url);
                }
              }}
            >
              {icon}
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <span className="admin-nav-heading block p-[0_10px] mb-2 text-[0.7rem] font-bold tracking-[0.08em] uppercase text-(--color-text-secondary) admin-nav-heading--secondary [&.admin-nav-heading--secondary]:mt-6 max-[700px]:[&.admin-nav-heading--secondary]:mt-3">
          Player
        </span>
        <a
          className="admin-back-link [&.admin-back-link]:relative [&.admin-back-link]:z-1 [&.admin-back-link]:flex [&.admin-back-link]:items-center [&.admin-back-link]:[gap:10px] [&.admin-back-link]:[padding:10px_12px] [&.admin-back-link]:text-[0.88rem] [&.admin-back-link]:no-underline [&.admin-back-link]:[border-radius:10px] [&.admin-back-link]:text-(--color-text-secondary) [&.admin-back-link]:font-semibold [&.admin-back-link]:[transition:background-color_var(--duration-fast)_var(--ease-out),_border-color_var(--duration-fast)_var(--ease-out),_color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out)] [&:hover]:bg-(--color-secondary) [&:hover]:text-(--color-text)"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate("/");
          }}
        >
          <LibraryIcon size={16} aria-hidden="true" />
          <span>Back to library</span>
        </a>
        <div className="admin-sidebar-footer mt-auto pt-4 max-[700px]:mt-3 max-[700px]:pt-3">
          <div className="admin-user-card flex items-center gap-2.5 p-2.5 rounded-[14px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised)">
            <span className="avatar grid place-items-center w-7.5 h-7.5 rounded-[50%] bg-(--color-primary) text-(--color-on-primary) text-[0.74rem] font-bold shrink-0">
              {session.account.username.slice(0, 2).toUpperCase()}
            </span>
            <div className="admin-user-meta min-w-0 [flex:1] [&_strong]:block [&_strong]:text-[0.84rem] [&_strong]:leading-[1.2] [&_strong]:overflow-hidden [&_strong]:text-ellipsis [&_strong]:whitespace-nowrap [&_small]:block [&_small]:text-[0.72rem]">
              <strong>{session.account.username}</strong>
              <small>Administrator</small>
            </div>
            <Button
              variant="quiet"
              size="compact-icon"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => void onSignOut()}
            >
              <LogOut size={15} aria-hidden="true" />
            </Button>
          </div>
        </div>
      </aside>
      <div className="admin-content [&_details_summary]:[cursor:pointer] [&_details_summary]:text-(--color-text-secondary) [&_details_summary]:[padding:10px_0] [&_details_summary]:text-[0.88rem] [&_details_summary]:font-semibold min-w-0 p-[28px_36px_56px] max-[1100px]:p-[24px_24px_48px] max-[700px]:p-[20px_16px_40px]">
        <div
          key={path}
          className="view-enter [animation:view-enter_var(--duration-normal)_var(--ease-out)]"
        >
          {content}
        </div>
      </div>
    </div>
  );
}

function Meter({
  label,
  icon,
  value,
  detail,
}: {
  label: string;
  icon: ReactNode;
  value: number | null | undefined;
  detail: string;
}) {
  return (
    <div className="metric p-[18px_20px] rounded-[16px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised) [&_strong]:block [&_strong]:text-[1.9rem] [&_strong]:leading-[1.15] [&_strong]:m-[12px_0_10px] [&_strong]:tabular-nums [&_strong]:text-(--color-heading) [&_progress]:block [&_progress]:w-full [&_progress]:h-1.5 [&_progress]:[border:0] [&_progress]:rounded-[999px] [&_progress]:overflow-hidden [&_progress]:[appearance:none] [&_progress]:bg-(--color-surface-muted) [&_p]:text-[0.76rem] [&_p]:text-(--color-text-secondary) [&_p]:m-[10px_0_0]">
      <div className="metric-header flex items-center gap-[7px] text-(--color-text-secondary) [&_h3]:text-[0.82rem] [&_h3]:font-semibold [&_h3]:text-(--color-text-secondary) [&_h3]:m-0">
        {icon}
        <h3>{label}</h3>
      </div>
      <strong>{value == null ? "Unavailable" : `${value.toFixed(0)}%`}</strong>
      <progress
        max={100}
        value={value ?? 0}
        aria-label={label}
        aria-valuetext={value == null ? "Unavailable" : undefined}
      />
      <p>{detail}</p>
    </div>
  );
}

function Overview({ games, onNavigate }: { games?: Game[]; onNavigate: (p: string) => void }) {
  const poll = usePoll<Authority>("/api/v1/admin/authority");
  const accounts = usePoll<Account[]>("/api/v1/admin/accounts", 30000);
  const data = poll.data;
  const active = Object.values(data?.observation.workloads ?? {}).filter((w) => !terminal(w.state));
  const report = data?.observation.report;
  const namesByPlayer = new Map(accounts.data?.map((a) => [a.playerId, a.username]));

  return (
    <>
      <AdminHeader
        title="Overview"
        error={poll.error}
        updated={poll.updated}
        refreshing={poll.refreshing}
        onRefresh={poll.refresh}
      />
      {!data ? (
        <Empty loading title="Loading observations">
          Checking the execution backend.
        </Empty>
      ) : (
        <>
          <section className="status-summary flex flex-wrap items-center justify-between gap-4 p-[20px_22px] rounded-[18px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised) mb-5 [&_h2]:text-[1.15rem] [&_h2]:mb-0.5 [&_p]:mb-0 [&_p]:text-(--color-text-secondary) [&_p]:text-[0.84rem] [&_.chips]:m-0 [&_.k-notice]:[flex-basis:100%]">
            <div className="status-summary-main flex items-center gap-4">
              <div
                className={`status-icon-tile grid place-items-center w-11 h-11 rounded-[12px] shrink-0 ${data.ready ? "status-icon-tile--ready [&.status-icon-tile--ready]:bg-(--color-primary) [&.status-icon-tile--ready]:text-(--color-on-primary)" : "status-icon-tile--warn [&.status-icon-tile--warn]:bg-(--color-warning-soft) [&.status-icon-tile--warn]:text-(--color-on-warning)"}`}
                aria-hidden="true"
              >
                {data.ready ? <Check size={20} /> : <AlertTriangle size={20} />}
              </div>
              <div>
                <h2>{healthLabel(data)}</h2>
                <p>
                  {data.authority?.authorityId ?? "No backend enrolled"} ·{" "}
                  {data.synchronized ? "Synchronized" : "Awaiting synchronization"} · inventory{" "}
                  {age(data.observation.inventoryReceivedAt)} · sample {age(report?.observedAt)}
                </p>
              </div>
            </div>
            <div className="chips flex flex-wrap gap-2 m-[0_0_20px]">
              {Object.entries(report?.checks ?? {}).map(([name, check]) => (
                <Badge
                  key={name}
                  title={check.reason}
                  className={check.ready ? "badge--ready" : "badge--unavailable"}
                >
                  {check.ready && <Check size={12} aria-hidden="true" />}
                  {humanCheckName(name)}
                </Badge>
              ))}
              <Badge
                className={
                  report?.gpus.some((g) => g.ready) ? "badge--ready" : "badge--unavailable"
                }
              >
                {report?.gpus.some((g) => g.ready) && <Check size={12} aria-hidden="true" />}
                GPU
              </Badge>
            </div>
            {data.observation.recoveryFault && (
              <Notice variant="error">Recovery required: {data.observation.recoveryFault}</Notice>
            )}
            {!data.observation.inventory.ready && (
              <Notice variant="warning">
                {data.observation.inventory.reason || "Inventory has not been verified."}
              </Notice>
            )}
            {!data.observation.catalogStatus.available && (
              <Notice variant="warning">
                {data.observation.catalogStatus.reason || "Catalog not available."}
              </Notice>
            )}
          </section>
          {report ? (
            <>
              <div className="metrics grid grid-cols-[repeat(5,_minmax(0,_1fr))] gap-3.5 mb-5.5 max-[1100px]:grid-cols-[repeat(2,_minmax(0,_1fr))] max-[700px]:grid-cols-[1fr_1fr]">
                <div className="metric p-[18px_20px] rounded-[16px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised) [&_strong]:block [&_strong]:text-[1.9rem] [&_strong]:leading-[1.15] [&_strong]:m-[12px_0_10px] [&_strong]:tabular-nums [&_strong]:text-(--color-heading) [&_progress]:block [&_progress]:w-full [&_progress]:h-1.5 [&_progress]:[border:0] [&_progress]:rounded-[999px] [&_progress]:overflow-hidden [&_progress]:[appearance:none] [&_progress]:bg-(--color-surface-muted) [&_p]:text-[0.76rem] [&_p]:text-(--color-text-secondary) [&_p]:m-[10px_0_0]">
                  <div className="metric-header flex items-center gap-[7px] text-(--color-text-secondary) [&_h3]:text-[0.82rem] [&_h3]:font-semibold [&_h3]:text-(--color-text-secondary) [&_h3]:m-0">
                    <Activity size={15} aria-hidden="true" />
                    <h3>Active sessions</h3>
                  </div>
                  <div className="metric-value-row flex items-baseline gap-2 [&_span]:text-[0.82rem] [&_span]:text-(--color-text-secondary)">
                    <strong>{active.length}</strong>
                    {accounts.data && <span>of {accounts.data.length} players</span>}
                  </div>
                  <div className="metric-badges flex flex-wrap gap-1.5">
                    {Array.from(new Set(active.map((w) => w.state))).map((state) => (
                      <Badge key={state} className={`badge--${stateTone(state)}`}>
                        <span
                          className={`status-dot inline-block w-[7px] h-[7px] rounded-[50%] [background:currentColor] shrink-0 status-dot--${stateTone(state)}`}
                        />
                        {active.filter((w) => w.state === state).length} {stateLabel(state)}
                      </Badge>
                    ))}
                  </div>
                </div>
                <Meter
                  label="CPU"
                  icon={<Cpu size={15} aria-hidden="true" />}
                  value={report.cpuPercent}
                  detail={`${report.cpuCores} logical processors`}
                />
                <Meter
                  label="Memory"
                  icon={<MemoryStick size={15} aria-hidden="true" />}
                  value={
                    report.memoryTotalBytes && report.memoryAvailableBytes != null
                      ? 100 * (1 - report.memoryAvailableBytes / report.memoryTotalBytes)
                      : null
                  }
                  detail={`${bytes(report.memoryAvailableBytes)} available / ${bytes(report.memoryTotalBytes)}`}
                />
                <Meter
                  label="GPU"
                  icon={<Monitor size={15} aria-hidden="true" />}
                  value={report.gpus[0]?.utilizationPercent}
                  detail={report.gpus[0]?.name ?? "No GPU observed"}
                />
                <Meter
                  label="Player storage"
                  icon={<HardDrive size={15} aria-hidden="true" />}
                  value={
                    !report.playerStorage.error && report.playerStorage.totalBytes
                      ? 100 *
                        (1 - report.playerStorage.availableBytes / report.playerStorage.totalBytes)
                      : null
                  }
                  detail={storageDescription(report.playerStorage)}
                />
              </div>
              <div className="admin-summaries grid grid-cols-[1.25fr_1fr] gap-4.5 mb-6 max-[1100px]:grid-cols-[1fr]">
                <section className="summary-card p-[20px_22px] rounded-[18px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised)">
                  <div className="summary-card-header flex items-center justify-between gap-3 mb-3 [&_h2]:m-0 [&_h2]:text-[1.1rem]">
                    <h2>Active sessions</h2>
                    <Button
                      variant="secondary"
                      size="compact"
                      onClick={() => onNavigate("/admin/workloads")}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Launch for player
                    </Button>
                  </div>
                  {active.map((w) => {
                    const game = games?.find((g) => g.softwareId === w.softwareId);
                    const gameName = game?.softwareName ?? w.softwareId;
                    const playerName = namesByPlayer.get(w.userId) ?? w.userId;
                    return (
                      <div
                        className="detail-row [&:hover]:[background-color:color-mix(in_srgb,_var(--color-secondary)_45%,_transparent)] [&:last-child]:border-b-0 [&:last-child]:[padding-bottom:0] p-[14px_8px] mx-[-8px] rounded-[8px] flex gap-4 justify-between items-center [border-bottom:1px_solid_var(--color-border)] text-[0.88rem] flex-wrap [overflow-wrap:anywhere] [transition:background-color_var(--duration-fast)_var(--ease-out)] [&_p]:m-[4px_0_0] [&_>_span]:text-(--color-text-secondary) [&_>_span]:text-right max-[700px]:[&_span]:text-left summary-session-row items-center"
                        key={w.workloadId}
                      >
                        <div className="summary-session-game flex items-center gap-3 min-w-0 [&_strong]:block [&_strong]:text-[0.9rem] [&_small]:block [&_small]:text-[0.76rem]">
                          <Cover
                            className="mini-thumb [&.mini-thumb]:w-12 [&.mini-thumb]:h-7 [&.mini-thumb]:rounded-[6px] [&.mini-thumb]:shrink-0 [&_>_span]:text-[0.65rem] [&_>_span]:p-[0_2px]"
                            url={game?.coverUrl}
                            name={gameName}
                          />
                          <div>
                            <strong>{gameName}</strong>
                            <small>
                              {playerName} · {w.display.width}×{w.display.height} · {w.display.fps}{" "}
                              FPS
                            </small>
                          </div>
                        </div>
                        <Badge className={`badge--${stateTone(w.state)}`}>
                          <span
                            className={`status-dot inline-block w-[7px] h-[7px] rounded-[50%] [background:currentColor] shrink-0 status-dot--${stateTone(w.state)}`}
                          />
                          {stateLabel(w.state)}
                        </Badge>
                      </div>
                    );
                  })}
                  {!active.length && <p className="muted">No active sessions</p>}
                </section>
                <section className="summary-card p-[20px_22px] rounded-[18px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised)">
                  <div className="summary-card-header flex items-center justify-between gap-3 mb-3 [&_h2]:m-0 [&_h2]:text-[1.1rem]">
                    <h2>Accounts</h2>
                    <Button size="compact" onClick={() => onNavigate("/admin/accounts")}>
                      <Plus size={14} aria-hidden="true" />
                      New account
                    </Button>
                  </div>
                  {accounts.data?.map((a) => (
                    <div
                      className="detail-row [&:hover]:[background-color:color-mix(in_srgb,_var(--color-secondary)_45%,_transparent)] [&:last-child]:border-b-0 [&:last-child]:[padding-bottom:0] p-[14px_8px] mx-[-8px] rounded-[8px] flex gap-4 justify-between items-center [border-bottom:1px_solid_var(--color-border)] text-[0.88rem] flex-wrap [overflow-wrap:anywhere] [transition:background-color_var(--duration-fast)_var(--ease-out)] [&_p]:m-[4px_0_0] [&_>_span]:text-(--color-text-secondary) [&_>_span]:text-right max-[700px]:[&_span]:text-left summary-account-row items-center"
                      key={a.accountId}
                    >
                      <div className="summary-account-user flex items-center gap-3 min-w-0">
                        <span className="avatar grid place-items-center w-7.5 h-7.5 rounded-[50%] bg-(--color-primary) text-(--color-on-primary) text-[0.74rem] font-bold shrink-0 avatar--sm [&.avatar--sm]:w-7 [&.avatar--sm]:h-7 [&.avatar--sm]:text-[0.7rem]">
                          {a.username.slice(0, 2).toUpperCase()}
                        </span>
                        <strong>{a.username}</strong>
                      </div>
                      <span className="summary-account-role">
                        {a.role === "admin" ? "Administrator" : "Player"} ·{" "}
                        {a.enabled ? "Enabled" : "Disabled"}
                      </span>
                    </div>
                  ))}
                </section>
              </div>
              {Date.now() - Date.parse(report.observedAt) >
                Math.max(15, 3 * report.sampleIntervalSeconds) * 1000 && (
                <Notice variant="warning">Resource measurements are stale.</Notice>
              )}
              <details className="admin-section m-[24px_0]">
                <summary>Resource details and readiness checks</summary>
                <section>
                  <h2>Graphics</h2>
                  {report.gpus.map((g) => (
                    <div
                      className="detail-row [&:hover]:[background-color:color-mix(in_srgb,_var(--color-secondary)_45%,_transparent)] [&:last-child]:border-b-0 [&:last-child]:[padding-bottom:0] p-[14px_8px] mx-[-8px] rounded-[8px] flex gap-4 justify-between items-center [border-bottom:1px_solid_var(--color-border)] text-[0.88rem] flex-wrap [overflow-wrap:anywhere] [transition:background-color_var(--duration-fast)_var(--ease-out)] [&_p]:m-[4px_0_0] [&_>_span]:text-(--color-text-secondary) [&_>_span]:text-right max-[700px]:[&_span]:text-left"
                      key={g.pci}
                    >
                      <div>
                        <h3>{g.name || g.vendor}</h3>
                        <small>
                          {g.pci} · {g.ready ? "Ready" : "Unavailable"}
                        </small>
                      </div>
                      <span>
                        {g.utilizationPercent == null
                          ? "Utilization unavailable"
                          : `${g.utilizationPercent}% utilization`}
                        <br />
                        {bytes(g.memoryUsedBytes)} / {bytes(g.memoryTotalBytes)} VRAM
                      </span>
                      {g.error && <p>{g.error}</p>}
                    </div>
                  ))}
                </section>
                <section className="admin-section m-[24px_0]">
                  <h2>Readiness checks</h2>
                  {Object.entries(report.checks).map(([name, check]) => (
                    <div
                      className="detail-row [&:hover]:[background-color:color-mix(in_srgb,_var(--color-secondary)_45%,_transparent)] [&:last-child]:border-b-0 [&:last-child]:[padding-bottom:0] p-[14px_8px] mx-[-8px] rounded-[8px] flex gap-4 justify-between items-center [border-bottom:1px_solid_var(--color-border)] text-[0.88rem] flex-wrap [overflow-wrap:anywhere] [transition:background-color_var(--duration-fast)_var(--ease-out)] [&_p]:m-[4px_0_0] [&_>_span]:text-(--color-text-secondary) [&_>_span]:text-right max-[700px]:[&_span]:text-left"
                      key={name}
                    >
                      <strong>{humanCheckName(name)}</strong>
                      <span>{check.ready ? "Ready" : check.reason || "Unavailable"}</span>
                    </div>
                  ))}
                  <div className="detail-row [&:hover]:[background-color:color-mix(in_srgb,_var(--color-secondary)_45%,_transparent)] [&:last-child]:border-b-0 [&:last-child]:[padding-bottom:0] p-[14px_8px] mx-[-8px] rounded-[8px] flex gap-4 justify-between items-center [border-bottom:1px_solid_var(--color-border)] text-[0.88rem] flex-wrap [overflow-wrap:anywhere] [transition:background-color_var(--duration-fast)_var(--ease-out)] [&_p]:m-[4px_0_0] [&_>_span]:text-(--color-text-secondary) [&_>_span]:text-right max-[700px]:[&_span]:text-left">
                    <strong>Docker storage</strong>
                    <span>{storageDescription(report.dockerStorage)}</span>
                  </div>
                  <p className="muted">
                    Measurements are informational. No capacity reservations or automatic resource
                    limits are applied.
                  </p>
                </section>
              </details>
            </>
          ) : (
            <Empty title="Waiting for measurements">
              The next resource report will appear here.
            </Empty>
          )}
        </>
      )}
    </>
  );
}

function Accounts() {
  const accounts = usePoll<Account[]>("/api/v1/admin/accounts");
  const authority = usePoll<Authority>("/api/v1/admin/authority");
  const [create, setCreate] = useState(false);
  const [reset, setReset] = useState<Account>();
  const [change, setChange] = useState<{
    account: Account;
    body: { enabled?: boolean; role?: string };
    label: string;
  }>();
  return (
    <>
      <AdminHeader
        title="Accounts"
        subtitle="Manage access and preserve player save ownership."
        error={accounts.error}
        updated={accounts.updated}
        refreshing={accounts.refreshing}
        onRefresh={accounts.refresh}
        action={
          <Button onClick={() => setCreate(true)}>
            <Plus size={15} aria-hidden="true" />
            Create account
          </Button>
        }
      />
      {!accounts.data ? (
        <Empty loading title="Loading accounts">
          Fetching account access.
        </Empty>
      ) : (
        <div className="admin-card p-[20px_22px] rounded-[18px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised) account-list">
          {accounts.data.map((account) => (
            <article
              className="account-row [&:hover]:[background-color:color-mix(in_srgb,_var(--color-secondary)_45%,_transparent)] [&:first-child]:[padding-top:10px] [&:last-child]:border-b-0 [&:last-child]:[padding-bottom:10px] flex items-center justify-between gap-5 p-[18px_8px] mx-[-8px] rounded-[10px] [border-bottom:1px_solid_var(--color-border)] [transition:background-color_var(--duration-fast)_var(--ease-out)] [&_h2]:text-[1.05rem] [&_h2]:mb-0.5 [&_p]:mb-0.5 [&_p]:text-(--color-text-secondary) [&_p]:text-[0.86rem] max-[700px]:items-start max-[700px]:[&_code]:[word-break:break-all]"
              key={account.accountId}
            >
              <div className="account-identity flex items-center gap-3.5 min-w-0">
                <span className="avatar grid place-items-center w-7.5 h-7.5 rounded-[50%] bg-(--color-primary) text-(--color-on-primary) text-[0.74rem] font-bold shrink-0">
                  {account.username.slice(0, 2).toUpperCase()}
                </span>
                <div>
                  <h2>{account.username}</h2>
                  <p>
                    {account.role === "admin" ? "Administrator" : "Player"} ·{" "}
                    {account.enabled ? "Enabled" : "Disabled"}
                  </p>
                  <small>
                    Player ID <code>{account.playerId}</code>
                  </small>
                </div>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger
                  className="overflow-trigger [&:hover]:bg-(--color-secondary) [&:hover]:text-(--color-text) [&:active]:[transform:scale(0.97)] inline-grid place-items-center w-8.5 h-8.5 rounded-[10px] [border:1px_solid_var(--color-border)] bg-transparent text-(--color-text-secondary) cursor-pointer [transition:background-color_var(--duration-fast)_var(--ease-out),_border-color_var(--duration-fast)_var(--ease-out),_color_var(--duration-fast)_var(--ease-out),_transform_var(--duration-fast)_var(--ease-out)]"
                  aria-label={`Actions for ${account.username}`}
                >
                  <MoreHorizontal size={16} aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="account-menu [&_.k-option]:flex [&_.k-option]:items-center [&_.k-option]:gap-2.5 min-w-52.5"
                >
                  <DropdownMenuItem onClick={() => setReset(account)}>
                    <KeyRound size={15} aria-hidden="true" />
                    Reset password
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      setChange({
                        account,
                        body: { role: account.role === "admin" ? "user" : "admin" },
                        label: account.role === "admin" ? "Make player" : "Make administrator",
                      })
                    }
                  >
                    <Shield size={15} aria-hidden="true" />
                    {account.role === "admin" ? "Make player" : "Make administrator"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className={
                      account.enabled
                        ? "menu-item--danger [&.menu-item--danger]:text-(--color-error)"
                        : undefined
                    }
                    onClick={() =>
                      setChange({
                        account,
                        body: { enabled: !account.enabled },
                        label: account.enabled ? "Disable account" : "Enable account",
                      })
                    }
                  >
                    <Ban size={15} aria-hidden="true" />
                    {account.enabled ? "Disable" : "Enable"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </article>
          ))}
        </div>
      )}
      {create && (
        <CreateAccount
          accounts={accounts.data ?? []}
          authority={authority.data}
          onClose={() => setCreate(false)}
          onSaved={accounts.refresh}
        />
      )}
      {reset && <PasswordReset account={reset} onClose={() => setReset(undefined)} />}
      {change && (
        <Confirm
          title={`${change.label}: ${change.account.username}?`}
          description="Changing access revokes this account’s sessions. At least one administrator must remain enabled."
          path={`/api/v1/admin/accounts/${change.account.accountId}`}
          method="PATCH"
          body={change.body}
          label={change.label}
          onClose={() => setChange(undefined)}
          onSaved={accounts.refresh}
        />
      )}
    </>
  );
}

function CreateAccount({
  accounts,
  authority,
  onClose,
  onSaved,
}: {
  accounts: Account[];
  authority?: Authority;
  onClose: () => void;
  onSaved: () => void;
}) {
  const task = useTask();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("user");
  const [adopt, setAdopt] = useState(false);
  const [playerId, setPlayerId] = useState("");
  const profiles = Object.values(authority?.observation.users ?? {}).filter(
    (p) => !accounts.some((a) => a.playerId === p.userId),
  );
  return (
    <Modal
      title="Create account"
      description="A new account gets its own permanent player identity. Existing saves can be adopted below."
      onClose={onClose}
    >
      {(close) => (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void task.run(async () => {
                await api("/api/v1/admin/accounts", "POST", {
                  username,
                  password,
                  role,
                  ...(adopt ? { playerId } : {}),
                });
                setPassword("");
                onSaved();
                close();
              });
            }}
          >
            <Field
              label="Username"
              name="username"
              minLength={3}
              maxLength={32}
              pattern="[A-Za-z0-9_][A-Za-z0-9_.-]{2,31}"
              autoComplete="off"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <Field
              label="Password"
              name="new-password"
              type="password"
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              hint="12–128 characters."
            />
            <SelectField label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="user">Player</option>
              <option value="admin">Administrator</option>
            </SelectField>
            <label className="checkbox flex gap-2.5 items-center m-[18px_0] text-[0.9rem] [&_input]:w-4.5 [&_input]:h-4.5 [&_input]:[accent-color:var(--color-primary)]">
              <input type="checkbox" checked={adopt} onChange={(e) => setAdopt(e.target.checked)} />
              Adopt an existing player ID
            </label>
            {adopt && (
              <>
                <Field
                  label="Existing player ID"
                  name="player-id"
                  list="observed-profiles"
                  required
                  pattern="[A-Za-z0-9][A-Za-z0-9_.-]{0,79}"
                  maxLength={80}
                  value={playerId}
                  onChange={(e) => setPlayerId(e.target.value)}
                  hint="This ID becomes immutable. It selects the player’s existing saves; it does not move data."
                />
                <datalist id="observed-profiles">
                  {profiles.map((p) => (
                    <option key={p.userId} value={p.userId}>
                      {p.displayName}
                      {p.archived ? " (archived)" : ""}
                    </option>
                  ))}
                </datalist>
              </>
            )}
            <ErrorNotice error={task.error} />
            {task.uncertain && (
              <Notice variant="warning">
                Check the account list before trying again. The account may have been created.
              </Notice>
            )}
            <div className="actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap">
              <Button variant="secondary" type="button" onClick={close}>
                Cancel
              </Button>
              <Button loading={task.busy} type="submit" disabled={task.busy || task.uncertain}>
                Create account
              </Button>
            </div>
          </form>
        </>
      )}
    </Modal>
  );
}

function PasswordReset({ account, onClose }: { account: Account; onClose: () => void }) {
  const task = useTask();
  const [password, setPassword] = useState("");
  return (
    <Modal
      title={`Reset password for ${account.username}`}
      description="All sessions for this account will be revoked. Share the new password privately."
      onClose={onClose}
    >
      {(close) => (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void task.run(async () => {
                await api(`/api/v1/admin/accounts/${account.accountId}/password`, "POST", {
                  password,
                });
                setPassword("");
                close();
              });
            }}
          >
            <Field
              label="New password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <ErrorNotice error={task.error} />
            <div className="actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap">
              <Button type="button" variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button loading={task.busy} type="submit" disabled={task.busy || task.uncertain}>
                Reset password
              </Button>
            </div>
          </form>
        </>
      )}
    </Modal>
  );
}

function Confirm({
  title,
  description,
  path,
  method = "POST",
  body,
  label,
  onClose,
  onSaved,
}: {
  title: string;
  description: string;
  path: string;
  method?: string;
  body: unknown;
  label: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const task = useTask();
  return (
    <Modal title={title} description={description} onClose={onClose}>
      {(close) => (
        <>
          <ErrorNotice error={task.error} />
          {task.uncertain && (
            <Notice variant="warning">
              The outcome is uncertain. Close this dialog and refresh the current state before
              submitting again.
            </Notice>
          )}
          <div className="actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap">
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              loading={task.busy}
              variant="danger"
              disabled={task.busy || task.uncertain}
              onClick={() =>
                void task.run(async () => {
                  await api(path, method, body);
                  onSaved();
                  close();
                })
              }
            >
              {label}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

function RotateCredential({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (value: { token: string }) => void;
}) {
  const task = useTask();
  // Reopening must check current authority state before permitting another rotation.
  const current = usePoll<Authority>("/api/v1/admin/authority");
  return (
    <Modal
      title="Rotate backend credential?"
      description="The existing credential and management connection will be revoked. Existing games keep running. Install the new token in the node credential file and restart node-agent."
      onClose={onClose}
    >
      {(close) => (
        <>
          <ErrorNotice error={task.error || current.error} />
          {task.uncertain && (
            <Notice variant="warning">
              The credential may already have rotated. Check the backend state before explicitly
              rotating again.
            </Notice>
          )}
          <div className="actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap">
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              loading={task.busy}
              variant="danger"
              disabled={task.busy || task.uncertain || !current.data?.authority || !!current.error}
              onClick={() =>
                void task.run(async () => {
                  const value = await api<{ token: string }>(
                    "/api/v1/admin/authority/token",
                    "POST",
                    {},
                  );
                  onSaved(value);
                })
              }
            >
              Rotate credential
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

function Backend() {
  const poll = usePoll<Authority>("/api/v1/admin/authority");
  const [enroll, setEnroll] = useState(false);
  const [rotate, setRotate] = useState(false);
  const [toggle, setToggle] = useState(false);
  const [secret, setSecret] = useState<{ token: string; frontDeskId?: string }>();
  const [copied, setCopied] = useState(false);
  const data = poll.data;
  return (
    <>
      <AdminHeader
        title="Execution backend"
        subtitle="One authority for this deployment. Credentials stay with the operator."
        error={poll.error}
        updated={poll.updated}
        refreshing={poll.refreshing}
        onRefresh={poll.refresh}
      />
      {(() => {
        if (!data) {
          return (
            <Empty loading title="Loading enrollment">
              Checking the configured authority.
            </Empty>
          );
        }
        if (data.authority) {
          return (
            <>
              <section className="admin-card p-[20px_22px] rounded-[18px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised) admin-section m-[24px_0]">
                <h2>{data.authority.authorityId}</h2>
                <dl className="properties grid grid-cols-[140px_minmax(0,_1fr)] gap-[16px_24px] text-[0.9rem] m-[20px_0] [&_dt]:font-[650] [&_dd]:m-0 [&_dd]:text-(--color-text-secondary) [&_dd]:[overflow-wrap:anywhere] max-[700px]:grid-cols-[110px_minmax(0,_1fr)] max-[700px]:gap-3.5">
                  <dt>Kind</dt>
                  <dd>{data.authority.kind}</dd>
                  <dt>State identity</dt>
                  <dd>
                    <code>{data.authority.stateId}</code>
                  </dd>
                  <dt>Access</dt>
                  <dd>{data.authority.enabled ? "Enabled" : "Disabled"}</dd>
                  <dt>Connection</dt>
                  <dd>
                    {data.connected ? "Connected" : "Offline"} ·{" "}
                    {data.synchronized ? "Synchronized" : "Awaiting synchronization"}
                  </dd>
                </dl>
                <div className="actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap start">
                  <Button variant="secondary" onClick={() => setToggle(true)}>
                    {data.authority.enabled ? "Disable backend" : "Enable backend"}
                  </Button>
                  <Button variant="secondary" onClick={() => setRotate(true)}>
                    Rotate credential
                  </Button>
                </div>
              </section>
              <Notice>
                Authority and state identity cannot be replaced here. Replacement or moving saves
                requires explicit recovery.
              </Notice>
            </>
          );
        }
        return (
          <Empty
            title="No execution backend enrolled"
            action={<Button onClick={() => setEnroll(true)}>Enroll backend</Button>}
          >
            Enroll a standalone node or plexus authority using its persistent identities.
          </Empty>
        );
      })()}
      {enroll && (
        <Enrollment
          onClose={() => setEnroll(false)}
          onSaved={(value) => {
            setSecret(value);
            setEnroll(false);
            poll.refresh();
          }}
        />
      )}
      {toggle && data?.authority && (
        <Confirm
          title={
            data.authority.enabled ? "Disable execution backend?" : "Enable execution backend?"
          }
          description="Disabling disconnects management and prevents new launches. Existing games keep running. Restart the execution authority after re-enabling management."
          path="/api/v1/admin/authority"
          method="PATCH"
          body={{ enabled: !data.authority.enabled }}
          label={data.authority.enabled ? "Disable backend" : "Enable backend"}
          onClose={() => setToggle(false)}
          onSaved={poll.refresh}
        />
      )}
      {rotate && (
        <RotateCredential
          onClose={() => {
            setRotate(false);
            poll.refresh();
          }}
          onSaved={(value) => {
            setSecret(value);
            setRotate(false);
            poll.refresh();
          }}
        />
      )}
      {secret && (
        <Modal
          title="Save the backend credential"
          description="This credential is shown once. Save it privately, install it in the node credential file and restart the node daemon. Closing this dialog discards this copy."
          onClose={() => {
            setSecret(undefined);
            setCopied(false);
          }}
        >
          <Field label="Backend token" value={secret.token} readOnly autoComplete="off" />
          {secret.frontDeskId && (
            <Field label="Front desk ID" value={secret.frontDeskId} readOnly />
          )}
          <div className="actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap">
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(secret.token);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? "Copied" : "Copy token"}
            </Button>
            <Button
              onClick={() => {
                const url = URL.createObjectURL(
                  new Blob([secret.token + "\n"], { type: "text/plain" }),
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = "front-desk-token";
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Download token
            </Button>
          </div>
          <p className="muted">
            Restrict the credential file to mode 0600. Keep the front desk ID in the node’s upstream
            configuration.
          </p>
        </Modal>
      )}
    </>
  );
}

function Enrollment({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (value: { token: string; frontDeskId: string }) => void;
}) {
  const task = useTask();
  const [id, setID] = useState("");
  const [state, setState] = useState("");
  const [kind, setKind] = useState("standalone");
  return (
    <Modal
      title="Enroll execution backend"
      description="Copy the authority ID and persistent state ID from the node’s local status. Enrollment cannot silently replace an existing authority."
      onClose={onClose}
    >
      {(close) => (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void task.run(async () =>
                onSaved(
                  await api("/api/v1/admin/authority", "POST", {
                    authorityId: id,
                    stateId: state,
                    kind,
                  }),
                ),
              );
            }}
          >
            <Field
              label="Authority ID"
              required
              pattern="[A-Za-z0-9][A-Za-z0-9_.-]{0,79}"
              maxLength={80}
              value={id}
              onChange={(e) => setID(e.target.value)}
            />
            <Field
              label="State ID"
              required
              pattern="[A-Za-z0-9][A-Za-z0-9_.-]{0,79}"
              maxLength={80}
              value={state}
              onChange={(e) => setState(e.target.value)}
            />
            <SelectField label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="standalone">Standalone node</option>
              <option value="plexus">Node plexus</option>
            </SelectField>
            <ErrorNotice error={task.error} />
            {task.uncertain && (
              <Notice variant="warning">
                Enrollment may have succeeded without returning its credential. Refresh and use
                credential rotation if necessary.
              </Notice>
            )}
            <div className="actions [&.start]:justify-start flex justify-end items-center gap-3 mt-6 flex-wrap">
              <Button type="button" variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button loading={task.busy} type="submit" disabled={task.busy || task.uncertain}>
                Enroll backend
              </Button>
            </div>
          </form>
        </>
      )}
    </Modal>
  );
}

function AdminWorkloads({ games }: { games?: Game[] }) {
  const workloads = usePoll<{
    intents: Intent[];
    workloads: { workload: ObservedWorkload; stale: boolean }[];
  }>("/api/v1/admin/workloads");
  const accounts = usePoll<Account[]>("/api/v1/admin/accounts", 30000);
  const [selected, setSelected] = useState<ObservedWorkload>();
  const [stop, setStop] = useState<{ id: string; name: string }>();
  const [launch, setLaunch] = useState<Game>();
  const [query, setQuery] = useState("");
  const [gameId, setGameId] = useState("");
  const data = workloads.data
    ? {
        ...workloads.data,
        workloads: workloads.data.workloads.map((item) => ({
          ...item.workload,
          stale: item.stale,
        })),
      }
    : undefined;
  const names = new Map(accounts.data?.map((a) => [a.playerId, a.username]));
  return (
    <>
      <AdminHeader
        title="Workloads"
        subtitle="Observed games and durable launch/stop intent."
        error={workloads.error}
        updated={workloads.updated}
        refreshing={workloads.refreshing}
        onRefresh={workloads.refresh}
      />
      <div className="admin-launch flex items-end gap-3.5 m-[0_0_20px] [&_.field]:m-0 [&_.field]:[flex:1] max-[700px]:flex-wrap max-[700px]:[&_.field]:[flex-basis:100%]">
        <SelectField
          label="Game to launch"
          value={gameId}
          onChange={(e) => setGameId(e.target.value)}
        >
          <option value="">Choose a game</option>
          {games?.map((g) => (
            <option key={g.softwareId} value={g.softwareId}>
              {g.softwareName}
            </option>
          ))}
        </SelectField>
        <Button
          disabled={!gameId}
          onClick={() => setLaunch(games?.find((g) => g.softwareId === gameId))}
        >
          Launch for account
        </Button>
      </div>
      <Field
        label="Filter workloads"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Account, game or workload ID"
      />
      {!data ? (
        <Empty loading title="Loading workloads">
          Fetching lifecycle history.
        </Empty>
      ) : (
        <>
          <div className="admin-card p-[20px_22px] rounded-[18px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised) workload-list flex flex-col">
            {data.workloads
              .filter((w) =>
                `${names.get(w.userId) ?? w.userId} ${w.softwareId} ${w.workloadId}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((w) => {
                const name = names.get(w.userId);
                return (
                  <article
                    className="workload-row [&:hover]:[background-color:color-mix(in_srgb,_var(--color-secondary)_45%,_transparent)] [&:first-child]:[padding-top:10px] [&:last-child]:border-b-0 [&:last-child]:[padding-bottom:10px] flex gap-4 items-center p-[18px_8px] mx-[-8px] rounded-[10px] [border-bottom:1px_solid_var(--color-border)] [transition:background-color_var(--duration-fast)_var(--ease-out)]"
                    key={w.workloadId}
                  >
                    <div className="workload-main [flex:1] min-w-0 [&_h2]:text-[1.1rem] [&_h2]:mb-1 [&_p]:mb-0.5 [&_p]:text-[0.88rem] [&_small]:block [&_small]:[overflow-wrap:anywhere]">
                      <h2>
                        {games?.find((g) => g.softwareId === w.softwareId)?.softwareName ??
                          w.softwareId}
                      </h2>
                      <p>
                        {name ?? "Unmapped local player"} · {stateLabel(w.state)}
                        {w.stale ? " · Last known state" : ""}
                      </p>
                      <small>
                        {w.softwareVersion} · {w.workloadId}
                      </small>
                    </div>
                    <Button variant="quiet" size="compact" onClick={() => setSelected(w)}>
                      Details
                    </Button>
                    {!terminal(w.state) && (
                      <Button
                        variant="secondary"
                        size="compact"
                        disabled={!name}
                        title={
                          !name ? "This local player is not associated with an account" : undefined
                        }
                        onClick={() =>
                          setStop({ id: w.workloadId, name: `${w.softwareId} for ${name}` })
                        }
                      >
                        Stop
                      </Button>
                    )}
                  </article>
                );
              })}
            {!data.workloads.length && (
              <Empty title="No observed workloads">
                Accepted games appear here when reported by the execution backend.
              </Empty>
            )}
          </div>
          <section className="admin-card p-[20px_22px] rounded-[18px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised) admin-section m-[24px_0]">
            <h2>Command intent</h2>
            {data.intents.map((intent) => (
              <div
                className="detail-row [&:hover]:[background-color:color-mix(in_srgb,_var(--color-secondary)_45%,_transparent)] [&:last-child]:border-b-0 [&:last-child]:[padding-bottom:0] p-[14px_8px] mx-[-8px] rounded-[8px] flex gap-4 justify-between items-center [border-bottom:1px_solid_var(--color-border)] text-[0.88rem] flex-wrap [overflow-wrap:anywhere] [transition:background-color_var(--duration-fast)_var(--ease-out)] [&_p]:m-[4px_0_0] [&_>_span]:text-(--color-text-secondary) [&_>_span]:text-right max-[700px]:[&_span]:text-left"
                key={intent.intentId}
              >
                <div>
                  <strong>
                    {accounts.data?.find((a) => a.accountId === intent.accountId)?.username ??
                      intent.accountId}{" "}
                    · {intent.softwareId}
                  </strong>
                  <p>
                    {stateLabel(intent.status)} · Desired: {intent.desired}
                  </p>
                  <small>{intent.intentId}</small>
                </div>
                {!terminal(intent.status) && intent.desired !== "stopped" && (
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={() =>
                      setStop({
                        id: intent.intentId,
                        name: `${intent.softwareId} for ${accounts.data?.find((a) => a.accountId === intent.accountId)?.username ?? "account"}`,
                      })
                    }
                  >
                    Stop
                  </Button>
                )}
              </div>
            ))}
          </section>
        </>
      )}
      {selected && (
        <Modal
          title="Workload details"
          description="Administrative observation; private IDs and diagnostics are not shown to players."
          onClose={() => setSelected(undefined)}
        >
          <dl className="properties grid grid-cols-[140px_minmax(0,_1fr)] gap-[16px_24px] text-[0.9rem] m-[20px_0] [&_dt]:font-[650] [&_dd]:m-0 [&_dd]:text-(--color-text-secondary) [&_dd]:[overflow-wrap:anywhere] max-[700px]:grid-cols-[110px_minmax(0,_1fr)] max-[700px]:gap-3.5">
            {Object.entries(
              data?.workloads.find((w) => w.workloadId === selected.workloadId) ?? selected,
            ).map(([key, value]) => (
              <div className="property contents" key={key}>
                <dt>{key}</dt>
                <dd>{typeof value === "object" ? JSON.stringify(value) : String(value)}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
      {stop && (
        <StopDialog
          admin
          name={stop.name}
          id={stop.id}
          onClose={() => setStop(undefined)}
          onSubmitted={workloads.refresh}
        />
      )}
      {launch && (
        <AdminLaunchDialog
          game={launch}
          onClose={() => setLaunch(undefined)}
          onSubmitted={workloads.refresh}
        />
      )}
    </>
  );
}

function healthLabel(data: Authority) {
  if (data.ready) return "Ready for launches";
  if (data.connected) return "Connected · not ready";
  return "Execution backend offline";
}

function storageDescription(disk: { totalBytes: number; availableBytes: number; error?: string }) {
  if (disk.error || !disk.totalBytes) return "Storage measurements unavailable";
  return `${bytes(disk.availableBytes)} free / ${bytes(disk.totalBytes)}`;
}
