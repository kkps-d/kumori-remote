import {
  Brand,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ThemeToggle,
} from "@kumori/ui";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Library as LibraryIcon,
  LogOut,
  Search,
  Shield,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, pendingActions, retryAction, setSession, usePoll } from "./api";
import type { Pending } from "./api";
import type { Game, Session, Workload } from "./types";
import { Empty, ErrorNotice, Field, SlidingIndicator } from "./common";
import { GameDetail, Library } from "./Player";
import { EmbeddedViewer } from "./EmbeddedViewer";
import { Administration } from "./admin";

function navigate(path: string) {
  history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function Link({
  path,
  children,
  active,
}: {
  path: string;
  children: React.ReactNode;
  active: boolean;
}) {
  return (
    <a
      href={path}
      aria-current={active ? "page" : undefined}
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
          e.preventDefault();
          navigate(path);
        }
      }}
    >
      {children}
    </a>
  );
}

function Login({ onSession, message }: { onSession: (s: Session) => void; message: string }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="login-layout">
      <div className="login-theme-toggle">
        <ThemeToggle iconOnly />
      </div>
      <section className="login-panel view-enter">
        <div className="login-header">
          <Brand />
          <h1>
            <span className="login-host-prefix">Sign in to </span>
            {location.host}
          </h1>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            try {
              const session = await api<Session>("/api/v1/auth/login", "POST", {
                username: name,
                password,
              });
              setPassword("");
              onSession(session);
            } catch (e) {
              setPassword("");
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field
            label="Username"
            name="username"
            autoComplete="username"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <ErrorNotice error={error || message} />
          <Button type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
        <small>Need an account or password reset? Contact your administrator.</small>
      </section>
    </main>
  );
}

export function App() {
  const [session, setCurrentSession] = useState<Session | null>();
  const [message, setMessage] = useState("");
  const [path, setPath] = useState(location.pathname);
  const [error, setError] = useState("");
  const accept = (value: Session | null) => {
    setSession(value);
    setCurrentSession(value);
  };
  useEffect(() => {
    let active = true;
    void api<Session>("/api/v1/auth/session")
      .then((s) => {
        if (active) accept(s);
      })
      .catch((e) => {
        if (active) {
          accept(null);
          if (e.status !== 401) setMessage("Could not reach the front desk. Try signing in again.");
        }
      });
    const expired = () => {
      accept(null);
      setMessage("Your session ended. Sign in again to continue.");
    };
    const pop = () => setPath(location.pathname);
    window.addEventListener("session-expired", expired);
    window.addEventListener("popstate", pop);
    return () => {
      active = false;
      window.removeEventListener("session-expired", expired);
      window.removeEventListener("popstate", pop);
    };
  }, []);

  const signOut = async () => {
    window.dispatchEvent(new Event("viewer-dispose"));
    try {
      await api("/api/v1/auth/logout", "POST", {});
      accept(null);
      setMessage("");
      navigate("/");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (session === undefined) {
    return (
      <main>
        <Empty title="Opening Kumori">Checking your session.</Empty>
      </main>
    );
  }
  if (!session) {
    return (
      <Login
        message={message}
        onSession={(s) => {
          setMessage("");
          setError("");
          accept(s);
        }}
      />
    );
  }
  return (
    <>
      <ErrorNotice error={error} />
      <SignedIn key={session.account.accountId} session={session} path={path} onSignOut={signOut} />
    </>
  );
}

function PendingRequests() {
  const [items, setItems] = useState<Pending[]>(() => pendingActions().filter((p) => !p.sending));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => {
    const update = () => setItems(pendingActions().filter((p) => !p.sending));
    window.addEventListener("actions-change", update);
    return () => window.removeEventListener("actions-change", update);
  }, []);
  if (!items.length) return null;
  return (
    <section className="pending" aria-label="Unconfirmed requests">
      <h2>Confirm your last request</h2>
      <p>
        The connection ended before a response arrived. Retrying uses the same request, so it cannot
        create a duplicate launch.
      </p>
      <ErrorNotice error={error} />
      {items.map((item) => (
        <div className="pending-row" key={item.key}>
          <span>{item.label}</span>
          <Button
            variant="secondary"
            size="compact"
            disabled={!!busy}
            onClick={async () => {
              setBusy(item.key);
              setError("");
              try {
                await retryAction(item);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy("");
              }
            }}
          >
            {busy === item.key ? "Checking…" : "Retry same request"}
          </Button>
        </div>
      ))}
    </section>
  );
}

function SignedIn({
  session,
  path,
  onSignOut,
}: {
  session: Session;
  path: string;
  onSignOut: () => Promise<void>;
}) {
  const catalog = usePoll<{ games: Game[] }>("/api/v1/catalog", 30000);
  const workloads = usePoll<{ workloads: Workload[] }>("/api/v1/workloads");
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const previousPath = useRef("/");
  const isShelf = path === "/" || path === "/games";
  const detailMatch = /^\/games?\/([^/]+)$/.exec(path);
  const detailId = detailMatch?.[1];
  const isAdmin = path.startsWith("/admin");
  const isAdminAuthorized = isAdmin && session.account.role === "admin";
  const streamId = path.startsWith("/games/stream/")
    ? path.slice("/games/stream/".length)
    : undefined;
  const isStream = !!streamId && /^[A-Za-z0-9_.-]+$/.test(streamId);

  useEffect(() => {
    if (!isStream) previousPath.current = path;
  }, [isStream, path]);

  const closeViewer = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    navigate(previousPath.current);
  }, []);
  const detailGame = detailId
    ? catalog.data?.games.find((g) => g.softwareId === detailId)
    : undefined;
  const hasShelfHero =
    isShelf &&
    (!!catalog.data?.games.some((g) => g.available) || !!workloads.data?.workloads.length);
  const overlayHeader = hasShelfHero || !!detailGame;

  useEffect(() => {
    if (!isShelf) return;
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !(e.target instanceof HTMLSelectElement) &&
        !(e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [isShelf]);

  const refresh = () => {
    catalog.refresh();
    workloads.refresh();
  };

  let content;
  if (isStream && streamId) {
    content = (
      <EmbeddedViewer
        key={streamId}
        workloadId={streamId}
        workloads={workloads.data?.workloads}
        games={catalog.data?.games}
        onClose={closeViewer}
      />
    );
  } else if (isAdmin) {
    if (session.account.role === "admin") {
      content = (
        <Administration
          path={path}
          games={catalog.data?.games}
          session={session}
          onNavigate={navigate}
          onSignOut={onSignOut}
        />
      );
    } else {
      content = (
        <Empty title="Administrator access required">
          Your account can access Play and Lobbies.
        </Empty>
      );
    }
  } else if (path === "/lobbies") {
    content = (
      <div className="lobbies-empty view-enter">
        <Empty
          icon={<Users size={26} aria-hidden="true" />}
          title="No lobbies yet"
          action={
            <Button variant="secondary" onClick={() => navigate("/")}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back to Play
            </Button>
          }
        >
          Lobbies aren’t set up on this front desk yet. Once enabled, you’ll be able to gather
          friends on this server and play together over a private virtual LAN.
        </Empty>
      </div>
    );
  } else {
    const props = {
      workloads: workloads.data?.workloads,
      error:
        catalog.error ||
        workloads.error ||
        (workloads.data?.workloads.some((w) => w.stale) ? "Game observations are stale." : ""),
      updated: workloads.updated,
      onRefresh: refresh,
      onNavigate: navigate,
    };
    if (detailGame) {
      content = <GameDetail key={detailGame.softwareId} game={detailGame} {...props} />;
    } else if (detailId) {
      content = (
        <Empty title={catalog.data ? "Game not found" : "Loading game"}>
          Return to Play to choose a game.
        </Empty>
      );
    } else if (isShelf) {
      content = <Library games={catalog.data?.games} query={query} {...props} />;
    } else {
      content = <Empty title="Page not found">Choose Play to continue.</Empty>;
    }
  }

  let mainClass = "app-main";
  if (isAdminAuthorized) mainClass = "app-main app-main--admin";
  else if (isStream) mainClass = "app-main app-main--stream";

  return (
    <>
      {!isAdminAuthorized && !isStream && (
        <header
          className={`site-header${overlayHeader ? " site-header--overlay" : ""}${detailGame ? " site-header--detail" : ""}`}
        >
          <div className="header-inner">
            {detailId && !isStream ? (
              <Button variant="secondary" className="back-pill" onClick={() => navigate("/")}>
                <ArrowLeft size={15} aria-hidden="true" />
                Back to library
              </Button>
            ) : (
              <Brand
                onClick={(e) => {
                  e.preventDefault();
                  navigate("/");
                }}
              />
            )}
            {!detailId && !isAdmin && (
              <nav aria-label="Main navigation">
                <SlidingIndicator
                  activeKey={isShelf ? "play" : path}
                  className="tab-indicator tab-indicator--nav"
                />
                <Link path="/" active={isShelf}>
                  <LibraryIcon size={15} aria-hidden="true" />
                  Play
                </Link>
                <Link path="/lobbies" active={path === "/lobbies"}>
                  <Users size={15} aria-hidden="true" />
                  Lobbies
                </Link>
              </nav>
            )}
            <div className="header-tools">
              {isShelf && (
                <div className="header-search">
                  <button
                    type="button"
                    className="header-search-button"
                    aria-label="Focus game search"
                    onClick={() => searchRef.current?.focus()}
                  >
                    <Search size={15} aria-hidden="true" />
                  </button>
                  <input
                    ref={searchRef}
                    aria-label="Search games"
                    type="search"
                    placeholder="Search games"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {!query && <kbd aria-hidden="true">/</kbd>}
                </div>
              )}
              <ThemeToggle iconOnly />
              <DropdownMenu>
                <DropdownMenuTrigger className="user-trigger">
                  <span className="avatar">
                    {session.account.username.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="user-trigger-name">{session.account.username}</span>
                  <ChevronDown size={14} aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="user-menu">
                  <div className="user-menu-header">
                    <span className="avatar">
                      {session.account.username.slice(0, 2).toUpperCase()}
                    </span>
                    <div>
                      <strong>{session.account.username}</strong>
                      <small>{session.account.role === "admin" ? "Administrator" : "Player"}</small>
                    </div>
                  </div>
                  <DropdownMenuSeparator />
                  {session.account.role === "admin" && (
                    <DropdownMenuItem
                      className="user-menu-admin"
                      onClick={() => navigate("/admin")}
                    >
                      <Shield size={15} aria-hidden="true" />
                      <span>Administration</span>
                      <ChevronRight size={14} aria-hidden="true" className="menu-chevron" />
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => void onSignOut()}>
                    <LogOut size={15} aria-hidden="true" />
                    <span>Sign out</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>
      )}
      <main className={mainClass}>
        {!isStream && <PendingRequests />}
        {content}
      </main>
    </>
  );
}
