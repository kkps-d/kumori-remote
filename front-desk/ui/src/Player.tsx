import { Badge, Button, LinkButton, Notice } from "@kumori/ui";
import { Gamepad2, Search } from "lucide-react";
import { useState } from "react";
import { api, mutate, usePoll } from "./api";
import {
  Cover,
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
import type { Account, Authority, Game, Workload } from "./types";

export function LaunchDialog({
  game,
  onClose,
  onSubmitted,
  admin = false,
}: {
  game: Game;
  onClose: () => void;
  onSubmitted: () => void;
  admin?: boolean;
}) {
  const task = useTask();
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [fps, setFPS] = useState("");
  const [account, setAccount] = useState("");
  const accounts = usePoll<Account[]>("/api/v1/admin/accounts", 30000);
  const authority = usePoll<Authority>("/api/v1/admin/authority", 30000);
  // Admin-only requests are mounted only in the administrator form wrapper below.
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
              catalogRevision: admin
                ? authority.data?.observation.catalogStatus.revision
                : game.catalogRevision,
              ...(Object.keys(display).length ? { display } : {}),
              ...(admin ? { accountId: account } : {}),
            };
            await mutate(
              admin ? "/api/v1/admin/play" : "/api/v1/play",
              body,
              `Launch ${game.softwareName}`,
            );
            onSubmitted();
            onClose();
          });
        }}
      >
        {admin && (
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
        )}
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
            disabled={
              task.busy || task.uncertain || (admin && (!account || !authority.data?.ready))
            }
          >
            {task.busy ? "Submitting…" : "Launch game"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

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

export function Library({
  games,
  workloads,
  error,
  updated,
  onRefresh,
  onGames,
}: {
  games?: Game[];
  workloads?: Workload[];
  error: string;
  updated?: Date;
  onRefresh: () => void;
  onGames: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Game>();
  const filtered = games?.filter((g) =>
    `${g.softwareName} ${g.description}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <div className="page-title">
        <div>
          <h1>Your library</h1>
          <p>Pick a game. Your progress stays with you.</p>
        </div>
        <div className="search">
          <Search size={18} aria-hidden="true" />
          <Field
            label="Search games"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search your library"
          />
        </div>
      </div>
      <Freshness error={error} updated={updated} onRefresh={onRefresh} />
      {(() => {
        if (!games)
          return <Empty title="Loading your games">Fetching the published game library.</Empty>;
        if (filtered?.length === 0)
          return (
            <Empty title={query ? "No matching games" : "No games published yet"}>
              {query
                ? "Try a different name or clear the search."
                : "Published games will appear here when the service is ready."}
            </Empty>
          );
        return (
          <div className="game-grid">
            {filtered?.map((game) => {
              const existing = workloads?.find(
                (w) =>
                  w.softwareId === game.softwareId &&
                  !terminal(w.status) &&
                  !terminal(w.state ?? ""),
              );
              return (
                <article className="game" key={game.softwareId}>
                  <Cover url={game.coverUrl} name={game.softwareName} />
                  <div className="game-body">
                    <div className="game-heading">
                      <h2>{game.softwareName}</h2>
                      <Badge size="compact">{availability(game, existing)}</Badge>
                    </div>
                    <p>{game.description}</p>
                    <div className="game-footer">
                      <span>Version {game.softwareVersion}</span>
                      <Button
                        size="compact"
                        disabled={!existing && (!game.available || !!error)}
                        variant={existing ? "secondary" : "primary"}
                        onClick={() => (existing ? onGames() : setSelected(game))}
                      >
                        {existing ? "View game" : "Launch"}
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        );
      })()}
      {selected && (
        <PlayerLaunch
          game={selected}
          onClose={() => setSelected(undefined)}
          onSubmitted={() => {
            onRefresh();
            onGames();
          }}
        />
      )}
    </>
  );
}

// Player forms never mount operator data hooks.
function PlayerLaunch(props: { game: Game; onClose: () => void; onSubmitted: () => void }) {
  const task = useTask();
  const [display, setDisplay] = useState({ width: "", height: "", fps: "" });
  const { game, onClose, onSubmitted } = props;
  return (
    <Modal
      title={`Launch ${game.softwareName}`}
      description={`Version ${game.softwareVersion}. Optional display settings apply to this launch only.`}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void task.run(async () => {
            const overrides = Object.fromEntries(
              Object.entries(display)
                .filter(([, v]) => v !== "")
                .map(([k, v]) => [k, Number(v)]),
            );
            await mutate(
              "/api/v1/play",
              {
                softwareId: game.softwareId,
                softwareVersion: game.softwareVersion,
                catalogRevision: game.catalogRevision,
                ...(Object.keys(overrides).length ? { display: overrides } : {}),
              },
              `Launch ${game.softwareName}`,
            );
            onSubmitted();
            onClose();
          });
        }}
      >
        <div className="form-grid">
          {(
            [
              ["width", "Width", 320, 16384],
              ["height", "Height", 240, 16384],
              ["fps", "Frame rate", 1, 240],
            ] as const
          ).map(([key, label, min, max]) => (
            <Field
              key={key}
              label={label}
              name={key}
              type="number"
              min={min}
              max={max}
              placeholder={String(game.launchDefaults[key])}
              value={display[key]}
              onChange={(e) => setDisplay({ ...display, [key]: e.target.value })}
            />
          ))}
        </div>
        <p className="muted">
          Leave blank for {game.launchDefaults.width} × {game.launchDefaults.height} at{" "}
          {game.launchDefaults.fps} FPS. Saved game data is retained.
        </p>
        <ErrorNotice error={task.error} />
        <div className="actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={task.busy || task.uncertain}>
            {task.busy ? "Submitting…" : "Launch game"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function MyGames({
  workloads,
  games,
  error,
  updated,
  onRefresh,
}: {
  workloads?: Workload[];
  games?: Game[];
  error: string;
  updated?: Date;
  onRefresh: () => void;
}) {
  const [stopping, setStopping] = useState<Workload>();
  const [history, setHistory] = useState(false);
  const active = workloads?.filter((w) => !terminal(w.state ?? w.status));
  const completed = workloads?.filter((w) => terminal(w.state ?? w.status));
  const render = (values: Workload[]) =>
    values.map((w) => {
      const game = games?.find((g) => g.softwareId === w.softwareId);
      return (
        <article key={w.workloadId} className="workload-row">
          <div className="workload-icon">
            <Gamepad2 aria-hidden="true" />
          </div>
          <div className="workload-main">
            <h2>{game?.softwareName ?? w.softwareId}</h2>
            <p>
              {stateLabel(
                w.status === "recoveryFault" || w.status === "pendingStop"
                  ? w.status
                  : (w.state ?? w.status),
              )}
              {w.stale ? " · Last known state" : ""}
            </p>
            {w.display && (
              <small>
                {w.display.width} × {w.display.height} · {w.display.fps} FPS
              </small>
            )}
            {w.localViewerUrl &&
              !w.stale &&
              !error &&
              w.desired === "running" &&
              w.state === "running" && (
                <div className="local-viewer">
                  <LinkButton href={w.localViewerUrl} target="_blank" rel="noopener noreferrer">
                    Open local viewer
                  </LinkButton>
                  <small>
                    On the game host:{" "}
                    <a href={w.localViewerUrl} target="_blank" rel="noopener noreferrer">
                      {w.localViewerUrl}
                    </a>
                  </small>
                </div>
              )}
            {w.status === "pendingStop" && (
              <small>The request is saved. Waiting for confirmed shutdown.</small>
            )}
            {w.state === "failed" && (
              <small>
                The game could not continue. Contact an administrator if it happens again.
              </small>
            )}
          </div>
          {!terminal(w.state ?? w.status) && (
            <Button
              variant="secondary"
              size="compact"
              disabled={w.desired === "stopped" || w.state === "stopping"}
              onClick={() => setStopping(w)}
            >
              {w.desired === "stopped" ? "Stop requested" : "Stop"}
            </Button>
          )}
        </article>
      );
    });
  return (
    <>
      <div className="page-title">
        <div>
          <h1>My games</h1>
          <p>Running games and your recent launches.</p>
        </div>
      </div>
      <Freshness error={error} updated={updated} onRefresh={onRefresh} />
      {(() => {
        if (!workloads)
          return <Empty title="Loading your games">Checking your recent launches.</Empty>;
        if (active?.length) return <div className="workload-list">{render(active)}</div>;
        return (
          <Empty title="Nothing running">Launch a game from your library to get started.</Empty>
        );
      })()}
      <Notice className="playback-note">
        Browser playback isn’t available yet. Use the local viewer on the game host to play.
      </Notice>
      {!!completed?.length && (
        <section className="history">
          <Button variant="quiet" onClick={() => setHistory(!history)} aria-expanded={history}>
            Completed launches ({completed.length})
          </Button>
          {history && render(completed)}
        </section>
      )}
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
    </>
  );
}

function availability(game: Game, workload?: Workload) {
  if (workload) return stateLabel(workload.state ?? workload.status);
  if (game.available) return "Available";
  return "Unavailable";
}
