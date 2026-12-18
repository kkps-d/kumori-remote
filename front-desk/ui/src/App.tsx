import { Brand, Button, ThemeToggle } from "@kumori/ui";
import { Gamepad2, Library as LibraryIcon, LogOut, Shield } from "lucide-react";
import { useEffect, useState } from "react";
import { api, pendingActions, retryAction, setSession, usePoll } from "./api";
import type { Pending } from "./api";
import type { Game, Session, Workload } from "./types";
import { Empty, ErrorNotice, Field } from "./common";
import { Library, MyGames } from "./Player";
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
      <section className="login-intro">
        <h1>
          Your games.
          <br />
          Your place to play.
        </h1>
        <p>Sign in to your Kumori library. Launch a game and pick up where you left off.</p>
      </section>
      <section className="login-panel">
        <h2>Welcome back</h2>
        <p>Use the account created by your administrator.</p>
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
  let content;
  if (session === undefined)
    content = (
      <main>
        <Empty title="Opening Kumori">Checking your session.</Empty>
      </main>
    );
  else if (!session)
    content = (
      <Login
        message={message}
        onSession={(s) => {
          setMessage("");
          setError("");
          accept(s);
        }}
      />
    );
  else content = <SignedIn key={session.account.accountId} session={session} path={path} />;
  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <Brand
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
          />
          {session && (
            <nav aria-label="Main navigation">
              <Link path="/" active={path === "/"}>
                <LibraryIcon size={17} aria-hidden="true" />
                Library
              </Link>
              <Link path="/games" active={path === "/games"}>
                <Gamepad2 size={17} aria-hidden="true" />
                My games
              </Link>
              {session.account.role === "admin" && (
                <Link path="/admin" active={path.startsWith("/admin")}>
                  <Shield size={17} aria-hidden="true" />
                  Administration
                </Link>
              )}
            </nav>
          )}
          <div className="header-tools">
            <ThemeToggle iconOnly />
            {session && (
              <>
                <span className="username">{session.account.username}</span>
                <Button
                  variant="quiet"
                  size="icon"
                  aria-label="Sign out"
                  onClick={async () => {
                    window.dispatchEvent(new Event("viewer-dispose"));
                    try {
                      await api("/api/v1/auth/logout", "POST", {});
                      accept(null);
                      setMessage("");
                      navigate("/");
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  <LogOut size={19} />
                </Button>
              </>
            )}
          </div>
        </div>
      </header>
      <ErrorNotice error={error} />
      {content}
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
function SignedIn({ session, path }: { session: Session; path: string }) {
  const catalog = usePoll<{ games: Game[] }>("/api/v1/catalog", 30000);
  const workloads = usePoll<{ workloads: Workload[] }>("/api/v1/workloads");
  const refresh = () => {
    catalog.refresh();
    workloads.refresh();
  };
  let content;
  const streamId = path.startsWith("/games/stream/")
    ? path.slice("/games/stream/".length)
    : undefined;
  if (streamId && /^[A-Za-z0-9_.-]+$/.test(streamId)) {
    content = (
      <EmbeddedViewer
        key={streamId}
        workloadId={streamId}
        workloads={workloads.data?.workloads}
        onClose={() => navigate("/games")}
      />
    );
  } else if (path.startsWith("/admin")) {
    if (session.account.role === "admin")
      content = <Administration path={path} games={catalog.data?.games} onNavigate={navigate} />;
    else
      content = (
        <Empty title="Administrator access required">
          Your account can access Library and My games.
        </Empty>
      );
  } else if (path === "/games")
    content = (
      <MyGames
        workloads={workloads.data?.workloads}
        games={catalog.data?.games}
        error={workloads.error}
        updated={workloads.updated}
        onRefresh={workloads.refresh}
        onOpen={(id) => navigate(`/games/stream/${id}`)}
      />
    );
  else if (path === "/")
    content = (
      <Library
        games={catalog.data?.games}
        workloads={workloads.data?.workloads}
        error={catalog.error}
        updated={catalog.updated}
        onRefresh={refresh}
        onGames={() => navigate("/games")}
      />
    );
  else content = <Empty title="Page not found">Choose Library or My games to continue.</Empty>;
  return (
    <main className="app-main">
      <PendingRequests />
      {content}
    </main>
  );
}
