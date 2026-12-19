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
            onClose();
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
        <div className="form-grid">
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
        <div className="actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={task.busy || task.uncertain || !account || !authority.data?.ready}
          >
            {task.busy ? "Submitting…" : "Launch game"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AdminHeader({
  title,
  subtitle,
  error,
  updated,
  onRefresh,
  action,
}: {
  title: string;
  subtitle?: string;
  error: string;
  updated?: Date;
  onRefresh: () => void;
  action?: ReactNode;
}) {
  return (
    <>
      <div className="admin-topbar">
        <div>
          <h1>{title}</h1>
          {subtitle && <p className="admin-subtitle">{subtitle}</p>}
        </div>
        <div className="admin-topbar-tools">
          {!error && <Freshness compact error="" updated={updated} onRefresh={onRefresh} />}
          {action}
          <ThemeToggle iconOnly />
        </div>
      </div>
      {error && <Freshness error={error} updated={updated} onRefresh={onRefresh} />}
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
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <Brand
          onClick={(e) => {
            e.preventDefault();
            onNavigate("/");
          }}
        />
        <span className="admin-nav-heading">Operate</span>
        <nav aria-label="Administration">
          <SlidingIndicator activeKey={path} className="tab-indicator tab-indicator--admin" />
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
        <span className="admin-nav-heading admin-nav-heading--secondary">Player</span>
        <a
          className="admin-back-link"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate("/");
          }}
        >
          <LibraryIcon size={16} aria-hidden="true" />
          <span>Back to library</span>
        </a>
        <div className="admin-sidebar-footer">
          <div className="admin-user-card">
            <span className="avatar">{session.account.username.slice(0, 2).toUpperCase()}</span>
            <div className="admin-user-meta">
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
      <div className="admin-content">
        <div key={path} className="view-enter">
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
    <div className="metric">
      <div className="metric-header">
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
        onRefresh={poll.refresh}
      />
      {!data ? (
        <Empty title="Loading observations">Checking the execution backend.</Empty>
      ) : (
        <>
          <section className="status-summary">
            <div className="status-summary-main">
              <div
                className={`status-icon-tile ${data.ready ? "status-icon-tile--ready" : "status-icon-tile--warn"}`}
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
            <div className="chips">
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
              <div className="metrics">
                <div className="metric">
                  <div className="metric-header">
                    <Activity size={15} aria-hidden="true" />
                    <h3>Active sessions</h3>
                  </div>
                  <div className="metric-value-row">
                    <strong>{active.length}</strong>
                    {accounts.data && <span>of {accounts.data.length} players</span>}
                  </div>
                  <div className="metric-badges">
                    {Array.from(new Set(active.map((w) => w.state))).map((state) => (
                      <Badge key={state} className={`badge--${stateTone(state)}`}>
                        <span className={`status-dot status-dot--${stateTone(state)}`} />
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
              <div className="admin-summaries">
                <section className="summary-card">
                  <div className="summary-card-header">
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
                      <div className="detail-row summary-session-row" key={w.workloadId}>
                        <div className="summary-session-game">
                          <Cover className="mini-thumb" url={game?.coverUrl} name={gameName} />
                          <div>
                            <strong>{gameName}</strong>
                            <small>
                              {playerName} · {w.display.width}×{w.display.height} · {w.display.fps}{" "}
                              FPS
                            </small>
                          </div>
                        </div>
                        <Badge className={`badge--${stateTone(w.state)}`}>
                          <span className={`status-dot status-dot--${stateTone(w.state)}`} />
                          {stateLabel(w.state)}
                        </Badge>
                      </div>
                    );
                  })}
                  {!active.length && <p className="muted">No active sessions</p>}
                </section>
                <section className="summary-card">
                  <div className="summary-card-header">
                    <h2>Accounts</h2>
                    <Button size="compact" onClick={() => onNavigate("/admin/accounts")}>
                      <Plus size={14} aria-hidden="true" />
                      New account
                    </Button>
                  </div>
                  {accounts.data?.map((a) => (
                    <div className="detail-row summary-account-row" key={a.accountId}>
                      <div className="summary-account-user">
                        <span className="avatar avatar--sm">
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
              <details className="admin-section">
                <summary>Resource details and readiness checks</summary>
                <section>
                  <h2>Graphics</h2>
                  {report.gpus.map((g) => (
                    <div className="detail-row" key={g.pci}>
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
                <section className="admin-section">
                  <h2>Readiness checks</h2>
                  {Object.entries(report.checks).map(([name, check]) => (
                    <div className="detail-row" key={name}>
                      <strong>{humanCheckName(name)}</strong>
                      <span>{check.ready ? "Ready" : check.reason || "Unavailable"}</span>
                    </div>
                  ))}
                  <div className="detail-row">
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
        onRefresh={accounts.refresh}
        action={
          <Button onClick={() => setCreate(true)}>
            <Plus size={15} aria-hidden="true" />
            Create account
          </Button>
        }
      />
      {!accounts.data ? (
        <Empty title="Loading accounts">Fetching account access.</Empty>
      ) : (
        <div className="admin-card account-list">
          {accounts.data.map((account) => (
            <article className="account-row" key={account.accountId}>
              <div className="account-identity">
                <span className="avatar">{account.username.slice(0, 2).toUpperCase()}</span>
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
                  className="overflow-trigger"
                  aria-label={`Actions for ${account.username}`}
                >
                  <MoreHorizontal size={16} aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="account-menu">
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
                    className={account.enabled ? "menu-item--danger" : undefined}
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
            onClose();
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
        <label className="checkbox">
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
        <div className="actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={task.busy || task.uncertain}>
            {task.busy ? "Creating…" : "Create account"}
          </Button>
        </div>
      </form>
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
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void task.run(async () => {
            await api(`/api/v1/admin/accounts/${account.accountId}/password`, "POST", { password });
            setPassword("");
            onClose();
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
        <div className="actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={task.busy || task.uncertain}>
            Reset password
          </Button>
        </div>
      </form>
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
      <ErrorNotice error={task.error} />
      {task.uncertain && (
        <Notice variant="warning">
          The outcome is uncertain. Close this dialog and refresh the current state before
          submitting again.
        </Notice>
      )}
      <div className="actions">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={task.busy || task.uncertain}
          onClick={() =>
            void task.run(async () => {
              await api(path, method, body);
              onSaved();
              onClose();
            })
          }
        >
          {task.busy ? "Saving…" : label}
        </Button>
      </div>
    </Modal>
  );
}

function Backend() {
  const poll = usePoll<Authority>("/api/v1/admin/authority");
  const task = useTask();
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
        onRefresh={poll.refresh}
      />
      {(() => {
        if (!data) {
          return <Empty title="Loading enrollment">Checking the configured authority.</Empty>;
        }
        if (data.authority) {
          return (
            <>
              <section className="admin-card admin-section">
                <h2>{data.authority.authorityId}</h2>
                <dl className="properties">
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
                <div className="actions start">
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
        <Modal
          title="Rotate backend credential?"
          description="The existing credential and management connection will be revoked. Existing games keep running. Install the new token in the node credential file and restart node-agent."
          onClose={() => setRotate(false)}
        >
          <ErrorNotice error={task.error} />
          {task.uncertain && (
            <Notice variant="warning">
              The credential may already have rotated. Check the backend state before explicitly
              rotating again.
            </Notice>
          )}
          <div className="actions">
            <Button variant="secondary" onClick={() => setRotate(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={task.busy || task.uncertain}
              onClick={() =>
                void task.run(async () => {
                  const value = await api<{ token: string }>(
                    "/api/v1/admin/authority/token",
                    "POST",
                    {},
                  );
                  setSecret(value);
                  setRotate(false);
                  poll.refresh();
                })
              }
            >
              Rotate credential
            </Button>
          </div>
        </Modal>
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
          <div className="actions">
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
        <div className="actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={task.busy || task.uncertain}>
            Enroll backend
          </Button>
        </div>
      </form>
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
        onRefresh={workloads.refresh}
      />
      <div className="admin-launch">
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
        <Empty title="Loading workloads">Fetching lifecycle history.</Empty>
      ) : (
        <>
          <div className="admin-card workload-list">
            {data.workloads
              .filter((w) =>
                `${names.get(w.userId) ?? w.userId} ${w.softwareId} ${w.workloadId}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((w) => {
                const name = names.get(w.userId);
                return (
                  <article className="workload-row" key={w.workloadId}>
                    <div className="workload-main">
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
          <section className="admin-card admin-section">
            <h2>Command intent</h2>
            {data.intents.map((intent) => (
              <div className="detail-row" key={intent.intentId}>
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
          <dl className="properties">
            {Object.entries(
              data?.workloads.find((w) => w.workloadId === selected.workloadId) ?? selected,
            ).map(([key, value]) => (
              <div className="property" key={key}>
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
