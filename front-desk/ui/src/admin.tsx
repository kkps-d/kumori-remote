import { Badge, Button, Notice } from "@kumori/ui";
import { useState } from "react";
import { api, usePoll } from "./api";
import {
  age,
  bytes,
  Empty,
  ErrorNotice,
  Field,
  Freshness,
  Modal,
  SelectField,
  stateLabel,
  terminal,
  useTask,
} from "./common";
import { LaunchDialog, StopDialog } from "./Player";
import type { Account, Authority, Game, Intent, ObservedWorkload } from "./types";

export function Administration({
  path,
  games,
  onNavigate,
}: {
  path: string;
  games?: Game[];
  onNavigate: (p: string) => void;
}) {
  const sections = [
    ["/admin", "Overview"],
    ["/admin/accounts", "Accounts"],
    ["/admin/authority", "Execution backend"],
    ["/admin/workloads", "Workloads"],
  ];
  let content;
  if (path === "/admin") content = <Overview />;
  else if (path === "/admin/accounts") content = <Accounts />;
  else if (path === "/admin/authority") content = <Backend />;
  else if (path === "/admin/workloads") content = <AdminWorkloads games={games} />;
  else content = <Empty title="Page not found">Choose an administration section.</Empty>;
  return (
    <div className="admin-layout">
      <aside>
        <h2>Administration</h2>
        <nav aria-label="Administration">
          {sections.map(([url, label]) => (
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
              {label}
            </a>
          ))}
        </nav>
      </aside>
      <div className="admin-content">{content}</div>
    </div>
  );
}
function Meter({
  label,
  value,
  detail,
}: {
  label: string;
  value: number | null | undefined;
  detail: string;
}) {
  return (
    <div className="metric">
      <div>
        <h3>{label}</h3>
        <strong>{value == null ? "Unavailable" : `${value.toFixed(0)}%`}</strong>
      </div>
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
function Overview() {
  const poll = usePoll<Authority>("/api/v1/admin/authority");
  const data = poll.data;
  const report = data?.observation.report;
  return (
    <>
      <div className="page-title">
        <div>
          <h1>Overview</h1>
          <p>Current execution health and resource observations.</p>
        </div>
      </div>
      <Freshness error={poll.error} updated={poll.updated} onRefresh={poll.refresh} />
      {!data ? (
        <Empty title="Loading observations">Checking the execution backend.</Empty>
      ) : (
        <>
          <section className="status-summary">
            <h2>{healthLabel(data)}</h2>
            <p>
              {data.authority?.authorityId ?? "No backend enrolled"} ·{" "}
              {data.synchronized ? "Synchronized" : "Awaiting synchronization"}
            </p>
            <p>
              Inventory received {age(data.observation.inventoryReceivedAt)}. Resource sample{" "}
              {age(report?.observedAt)}.
            </p>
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
                <Meter
                  label="CPU"
                  value={report.cpuPercent}
                  detail={`${report.cpuCores} logical processors`}
                />
                <Meter
                  label="Memory"
                  value={
                    report.memoryTotalBytes && report.memoryAvailableBytes != null
                      ? 100 * (1 - report.memoryAvailableBytes / report.memoryTotalBytes)
                      : null
                  }
                  detail={`${bytes(report.memoryAvailableBytes)} available / ${bytes(report.memoryTotalBytes)}`}
                />
                <Meter
                  label="Player storage"
                  value={
                    !report.playerStorage.error && report.playerStorage.totalBytes
                      ? 100 *
                        (1 - report.playerStorage.availableBytes / report.playerStorage.totalBytes)
                      : null
                  }
                  detail={storageDescription(report.playerStorage)}
                />
              </div>
              {Date.now() - Date.parse(report.observedAt) >
                Math.max(15, 3 * report.sampleIntervalSeconds) * 1000 && (
                <Notice variant="warning">Resource measurements are stale.</Notice>
              )}
              <section className="admin-section">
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
                    <strong>{name}</strong>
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
      <div className="page-title">
        <div>
          <h1>Accounts</h1>
          <p>Manage access and preserve player save ownership.</p>
        </div>
        <Button onClick={() => setCreate(true)}>Create account</Button>
      </div>
      <Freshness error={accounts.error} updated={accounts.updated} onRefresh={accounts.refresh} />
      {!accounts.data ? (
        <Empty title="Loading accounts">Fetching account access.</Empty>
      ) : (
        <div className="account-list">
          {accounts.data.map((account) => (
            <article className="account-row" key={account.accountId}>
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
              <div className="row-actions">
                <Button variant="quiet" size="compact" onClick={() => setReset(account)}>
                  Reset password
                </Button>
                <Button
                  variant="quiet"
                  size="compact"
                  onClick={() =>
                    setChange({
                      account,
                      body: { role: account.role === "admin" ? "user" : "admin" },
                      label: account.role === "admin" ? "Make player" : "Make administrator",
                    })
                  }
                >
                  {account.role === "admin" ? "Make player" : "Make administrator"}
                </Button>
                <Button
                  variant={account.enabled ? "danger" : "secondary"}
                  size="compact"
                  onClick={() =>
                    setChange({
                      account,
                      body: { enabled: !account.enabled },
                      label: account.enabled ? "Disable account" : "Enable account",
                    })
                  }
                >
                  {account.enabled ? "Disable" : "Enable"}
                </Button>
              </div>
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
      {reset && <PasswordReset account={reset} onClose={() => setReset(undefined)} />}{" "}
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
      <div className="page-title">
        <div>
          <h1>Execution backend</h1>
          <p>One authority for this deployment. Credentials stay with the operator.</p>
        </div>
      </div>
      <Freshness error={poll.error} updated={poll.updated} onRefresh={poll.refresh} />
      {(() => {
        if (!data)
          return <Empty title="Loading enrollment">Checking the configured authority.</Empty>;
        if (data.authority)
          return (
            <>
              <section className="admin-section">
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
        return (
          <Empty title="No execution backend enrolled">
            Enroll a standalone node or plexus authority using its persistent identities.
            <div className="actions start">
              <Button onClick={() => setEnroll(true)}>Enroll backend</Button>
            </div>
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
      <div className="page-title">
        <div>
          <h1>Workloads</h1>
          <p>Observed games and durable launch/stop intent.</p>
        </div>
      </div>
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
      <Freshness
        error={workloads.error}
        updated={workloads.updated}
        onRefresh={workloads.refresh}
      />
      {!data ? (
        <Empty title="Loading workloads">Fetching lifecycle history.</Empty>
      ) : (
        <>
          <div className="workload-list">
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
          </div>
          {!data.workloads.length && (
            <Empty title="No observed workloads">
              Accepted games appear here when reported by the execution backend.
            </Empty>
          )}
          <section className="admin-section">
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
      )}{" "}
      {launch && (
        <LaunchDialog
          admin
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
