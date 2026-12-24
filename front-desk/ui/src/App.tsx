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
    <main className="login-layout relative isolate overflow-x-clip min-h-[100svh] p-[32px_16px] grid place-items-center">
      <div className="login-theme-toggle fixed top-[max(20px,_env(safe-area-inset-top))] right-[max(24px,_env(safe-area-inset-right))] z-[5]">
        <ThemeToggle iconOnly />
      </div>
      <section className="login-panel w-[min(410px,_100%)] rounded-[var(--radius-card)] p-[36px_32px_32px] [border:1px_solid_var(--color-border)] [box-shadow:var(--shadow-panel)] [backdrop-filter:blur(20px)] [background:color-mix(in_srgb,_var(--color-surface-raised)_88%,_transparent)] [&_form]:m-[0_0_20px] [&_>_small]:block [&_>_small]:text-center [&_>_small]:text-[0.8rem] view-enter [animation:view-enter_var(--duration-normal)_var(--ease-out)]">
        <div className="login-header text-center mb-7 [&_.k-brand]:justify-center [&_.k-brand]:text-[1.7rem] [&_h1]:[font-family:var(--font-body,_'Manrope',_sans-serif)] [&_h1]:text-[0.95rem] [&_h1]:font-bold [&_h1]:m-[14px_0_0] [&_h1]:tracking-normal">
          <Brand />
          <h1>
            <span className="login-host-prefix font-medium text-(--color-text-secondary)">
              Sign in to{" "}
            </span>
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
    const update = () =>
      setItems((previous) => {
        const visible = new Set(previous.map((item) => item.key));
        return pendingActions().filter((item) => !item.sending || visible.has(item.key));
      });
    window.addEventListener("actions-change", update);
    return () => window.removeEventListener("actions-change", update);
  }, []);
  if (!items.length) return null;
  return (
    <section
      className="pending p-[20px_24px] bg-(--color-warning-soft) text-(--color-on-warning) rounded-[16px] m-[16px_0_24px] [&_h2]:[color:inherit]"
      aria-label="Unconfirmed requests"
    >
      <h2>Confirm your last request</h2>
      <p>
        The connection ended before a response arrived. Retrying uses the same request, so it cannot
        create a duplicate launch.
      </p>
      <ErrorNotice error={error} />
      {items.map((item) => (
        <div
          className="pending-row flex justify-between gap-4 items-center mt-3.5 max-[700px]:flex-wrap"
          key={item.key}
        >
          <span>{item.label}</span>
          <Button
            variant="secondary"
            size="compact"
            disabled={!!busy || !!item.sending}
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
  const [librarySearch, setLibrarySearch] = useState(
    () => matchMedia("(max-width: 1100px)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(max-width: 1100px)");
    const update = () => setLibrarySearch(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const headerRef = useRef<HTMLElement>(null);
  const [libraryDocked, setLibraryDocked] = useState(false);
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
  const overlayHeader = (hasShelfHero && !(librarySearch && libraryDocked)) || !!detailGame;
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const update = () => {
      const height = header.getBoundingClientRect().height;
      document.documentElement.style.setProperty("--front-desk-topbar-height", `${height}px`);
    };
    const observer = new ResizeObserver(update);
    observer.observe(header);
    update();
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--front-desk-topbar-height");
    };
  }, [path, isStream, isAdminAuthorized]);
  useEffect(() => {
    if (!isShelf || !librarySearch) {
      setLibraryDocked(false);
      return;
    }
    let frame = 0;
    const update = () => {
      const progress = Math.min(Math.max(window.scrollY / 120, 0), 1);
      headerRef.current?.style.setProperty("--library-header-progress", String(progress));
      // Keep labels readable while a light surface fades over the dark artwork.
      let lightInk = "#f4f7f8";
      if (progress >= 0.45) lightInk = "#000";
      if (progress >= 0.85) lightInk = "var(--color-text-secondary)";
      headerRef.current?.style.setProperty("--library-header-light-ink", lightInk);
      setLibraryDocked(progress === 1);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      headerRef.current?.style.removeProperty("--library-header-progress");
      headerRef.current?.style.removeProperty("--library-header-light-ink");
    };
  }, [path, isShelf, librarySearch]);
  useEffect(() => {
    if (!isShelf) return;
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !matchMedia("(max-width: 700px)").matches &&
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
        mode={session.account.role === "user" ? "simple" : "full"}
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
      <div className="lobbies-empty min-h-[calc(100svh_-_140px)] grid place-items-center view-enter [animation:view-enter_var(--duration-normal)_var(--ease-out)]">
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
      content = (
        <GameDetail
          key={detailGame.softwareId}
          game={detailGame}
          games={catalog.data?.games}
          {...props}
        />
      );
    } else if (detailId) {
      content = (
        <Empty title={catalog.data ? "Game not found" : "Loading game"}>
          Return to Play to choose a game.
        </Empty>
      );
    } else if (isShelf) {
      content = (
        <Library
          games={catalog.data?.games}
          query={query}
          onQueryChange={setQuery}
          searchRef={searchRef}
          librarySearch={librarySearch}
          {...props}
        />
      );
    } else {
      content = <Empty title="Page not found">Choose Play to continue.</Empty>;
    }
  }

  let mainClass =
    "app-main max-w-[none] p-[0_0_64px] max-[1100px]:p-[0_0_56px] max-[700px]:p-[0_0_40px]";
  if (isAdminAuthorized) mainClass = "app-main app-main--admin";
  else if (isStream) mainClass = "app-main app-main--stream";

  return (
    <>
      {!isAdminAuthorized && !isStream && (
        <header
          ref={headerRef}
          data-scroll-library={(isShelf && librarySearch) || undefined}
          data-docked={(isShelf && librarySearch && libraryDocked) || undefined}
          className={`site-header relative z-[10] bg-(--color-canvas) [border-bottom:1px_solid_var(--color-border)] [&_.k-button--icon]:w-[var(--topbar-control-height)] [&_.k-button--icon]:h-[var(--topbar-control-height)] [&_.k-button--icon]:min-h-[var(--topbar-control-height)] [&_.k-button--icon]:p-0 [&_.k-button--icon]:rounded-[var(--radius-control)] [&_.k-button--compact-icon]:w-[var(--topbar-control-height)] [&_.k-button--compact-icon]:h-[var(--topbar-control-height)] [&_.k-button--compact-icon]:min-h-[var(--topbar-control-height)] [&_.k-button--compact-icon]:p-0 [&_.k-button--compact-icon]:rounded-[var(--radius-control)]${overlayHeader ? " site-header--overlay [&.site-header--overlay_nav_a]:[color:rgba(244,_247,_248,_0.8)] [&.site-header--overlay_nav_a:hover]:[background:rgba(255,_255,_255,_0.12)] [&.site-header--overlay_nav_a:hover]:[color:#fff] [&.site-header--overlay_nav_a[aria-current='page']]:[background:rgba(255,_255,_255,_0.16)] [&.site-header--overlay_nav_a[aria-current='page']]:[color:#fff] [&.site-header--overlay_nav_a[aria-current='page']]:[backdrop-filter:blur(10px)] [&.site-header--overlay_nav[data-indicator-ready='true']_a[aria-current='page']]:bg-transparent [&.site-header--overlay_nav[data-indicator-ready='true']_a[aria-current='page']]:backdrop-blur-none [&.site-header--overlay_nav[data-indicator-ready='true']_a[aria-current='page']:hover]:bg-transparent [&.site-header--overlay_nav[data-indicator-ready='true']_a[aria-current='page']:hover]:backdrop-blur-none [&.site-header--overlay_.back-pill:hover]:[background:rgba(18,_26,_30,_0.8)] [&.site-header--overlay_.header-search-button:hover]:[color:#fff] [&.site-header--overlay_.header-search_input]:[background:rgba(18,_26,_30,_0.56)] [&.site-header--overlay_.header-search_input]:[border-color:rgba(255,_255,_255,_0.16)] [&.site-header--overlay_.header-search_input]:[color:#f4f7f8] [&.site-header--overlay_.header-search_input]:[backdrop-filter:blur(12px)] [&.site-header--overlay_.header-search_input:hover]:[background:rgba(18,_26,_30,_0.72)] [&.site-header--overlay_.header-search_input:hover]:[border-color:rgba(255,_255,_255,_0.3)] [&.site-header--overlay_.header-search_input:focus]:[background:rgba(18,_26,_30,_0.72)] [&.site-header--overlay_.header-search_input:focus]:[border-color:rgba(255,_255,_255,_0.3)] [&.site-header--overlay_.header-search_kbd]:[border-color:rgba(255,_255,_255,_0.22)] [&.site-header--overlay_.header-search_kbd]:[color:rgba(244,_247,_248,_0.72)] [&.site-header--overlay_.user-trigger:hover]:[background:rgba(18,_26,_30,_0.78)] [&.site-header--overlay_.user-trigger:hover]:[border-color:rgba(255,_255,_255,_0.28)] [&.site-header--overlay]:absolute [&.site-header--overlay]:top-0 [&.site-header--overlay]:left-0 [&.site-header--overlay]:right-0 [&.site-header--overlay]:bg-transparent [&.site-header--overlay]:border-b-transparent [&.site-header--overlay]:[color:#f4f7f8] [&.site-header--overlay_.tab-indicator--nav]:[background:rgba(255,_255,_255,_0.16)] [&.site-header--overlay_.tab-indicator--nav]:[backdrop-filter:blur(10px)] [&.site-header--overlay_.tab-indicator--nav]:[-webkit-backdrop-filter:blur(10px)] [&.site-header--overlay_.k-brand]:[color:#fff] [&.site-header--overlay_.back-pill]:[background:rgba(18,_26,_30,_0.62)] [&.site-header--overlay_.back-pill]:[color:#f4f7f8] [&.site-header--overlay_.back-pill]:[border:1px_solid_rgba(255,_255,_255,_0.16)] [&.site-header--overlay_.back-pill]:[backdrop-filter:blur(12px)] [&.site-header--overlay_.back-pill]:rounded-[var(--radius-control)] [&.site-header--overlay_.k-button--icon]:[background:rgba(18,_26,_30,_0.56)] [&.site-header--overlay_.k-button--icon]:[color:#f4f7f8] [&.site-header--overlay_.k-button--icon]:[border:1px_solid_rgba(255,_255,_255,_0.14)] [&.site-header--overlay_.k-button--icon]:[backdrop-filter:blur(12px)] [&.site-header--overlay_.k-button--compact-icon]:[background:rgba(18,_26,_30,_0.56)] [&.site-header--overlay_.k-button--compact-icon]:[color:#f4f7f8] [&.site-header--overlay_.k-button--compact-icon]:[border:1px_solid_rgba(255,_255,_255,_0.14)] [&.site-header--overlay_.k-button--compact-icon]:[backdrop-filter:blur(12px)] [&.site-header--overlay_.k-button--quiet]:[background:rgba(18,_26,_30,_0.56)] [&.site-header--overlay_.k-button--quiet]:[color:#f4f7f8] [&.site-header--overlay_.k-button--quiet]:[border:1px_solid_rgba(255,_255,_255,_0.14)] [&.site-header--overlay_.k-button--quiet]:[backdrop-filter:blur(12px)] [&.site-header--overlay_.header-search-button]:[color:rgba(244,_247,_248,_0.72)] [&.site-header--overlay_.user-trigger]:[background:rgba(18,_26,_30,_0.56)] [&.site-header--overlay_.user-trigger]:[border-color:rgba(255,_255,_255,_0.16)] [&.site-header--overlay_.user-trigger]:[color:#f4f7f8] [&.site-header--overlay_.user-trigger]:[backdrop-filter:blur(12px)]" : ""}${detailGame ? " site-header--detail" : ""}`}
        >
          <div className="header-inner [&_nav_a]:relative [&_nav_a]:z-1 [&_nav_a]:inline-flex [&_nav_a]:items-center [&_nav_a]:[gap:8px] [&_nav_a]:[height:var(--topbar-control-height)] [&_nav_a]:[padding:0_14px] [&_nav_a]:[border-radius:var(--radius-control)] [&_nav_a]:no-underline [&_nav_a]:text-(--color-text-secondary) [&_nav_a]:text-[0.88rem] [&_nav_a]:font-semibold [&_nav_a]:[transition:background-color_var(--duration-fast)_var(--ease-out),_border-color_var(--duration-fast)_var(--ease-out),_color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out)] [&_nav_a:hover]:bg-(--color-secondary) [&_nav_a:hover]:text-(--color-text) [&_nav_a[aria-current='page']]:text-(--color-on-accent-soft) [&_nav_a[aria-current='page']]:bg-(--color-accent-soft) [&_nav[data-indicator-ready='true']_a[aria-current='page']]:bg-transparent [&_nav[data-indicator-ready='true']_a[aria-current='page']]:backdrop-blur-none [&_nav[data-indicator-ready='true']_a[aria-current='page']:hover]:bg-transparent [&_nav[data-indicator-ready='true']_a[aria-current='page']:hover]:backdrop-blur-none max-w-[var(--page-max-width)] mx-auto min-h-17 p-[14px_var(--page-gutter)] flex items-center gap-7 [&_nav]:relative [&_nav]:isolate [&_nav]:flex [&_nav]:items-center [&_nav]:gap-1.5 max-[1100px]:p-[14px_var(--page-gutter)] max-[1100px]:gap-4 max-[700px]:p-[12px_var(--page-gutter)] max-[700px]:flex-wrap max-[700px]:gap-2.5 max-[700px]:[&_>_.k-brand]:mr-auto max-[700px]:[&_>_.k-brand]:text-[1.25rem] max-[700px]:[&_nav]:[order:3] max-[700px]:[&_nav]:[flex-basis:100%] max-[700px]:[&_nav]:gap-1.5">
            <Brand
              appearance={overlayHeader ? "overlay" : "auto"}
              onClick={(e) => {
                e.preventDefault();
                navigate("/");
              }}
            />
            {!isAdmin && (
              <nav aria-label="Main navigation">
                <SlidingIndicator
                  activeKey={isShelf || detailGame ? "play" : path}
                  className="tab-indicator [&[data-animated='true']]:[transition:transform_var(--duration-normal)_var(--ease-out),_width_var(--duration-normal)_var(--ease-out),_height_var(--duration-normal)_var(--ease-out),_background-color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out)] absolute top-0 left-0 z-0 pointer-events-none [will-change:transform,_width,_height] tab-indicator--nav [&.tab-indicator--nav]:rounded-[var(--radius-control)] [&.tab-indicator--nav]:bg-(--color-accent-soft)"
                />
                <Link path="/" active={isShelf || !!detailGame}>
                  <LibraryIcon size={15} aria-hidden="true" />
                  Play
                </Link>
                <Link path="/lobbies" active={path === "/lobbies"}>
                  <Users size={15} aria-hidden="true" />
                  Lobbies
                </Link>
              </nav>
            )}
            <div className="header-tools flex gap-2.5 items-center ml-auto max-[700px]:contents">
              {isShelf && !librarySearch && (
                <div className="header-search [&_input:hover]:border-(--color-input-border) relative flex items-center w-60 [&_input]:w-full [&_input]:h-[var(--topbar-control-height)] [&_input]:p-[0_34px_0_36px] [&_input]:rounded-[var(--radius-control)] [&_input]:[border:1px_solid_var(--color-border)] [&_input]:bg-(--color-surface-raised) [&_input]:text-(--color-text) [&_input]:text-[0.85rem] [&_input]:[transition:background-color_var(--duration-fast)_var(--ease-out),_border-color_var(--duration-fast)_var(--ease-out),_color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out)] [&_kbd]:absolute [&_kbd]:right-2.5 [&_kbd]:inline-grid [&_kbd]:place-items-center [&_kbd]:min-w-5 [&_kbd]:h-5 [&_kbd]:p-[0_5px] [&_kbd]:rounded-[5px] [&_kbd]:[border:1px_solid_var(--color-border)] [&_kbd]:[font-family:inherit] [&_kbd]:text-[0.72rem] [&_kbd]:text-(--color-text-secondary) [&_kbd]:pointer-events-none max-[700px]:[order:4] max-[700px]:w-full">
                  <button
                    type="button"
                    className="header-search-button [&:hover]:text-(--color-text) absolute left-1 z-[1] grid place-items-center w-7 h-7 p-0 [border:0] rounded-[8px] bg-transparent cursor-pointer text-(--color-text-secondary) [transition:background-color_var(--duration-fast)_var(--ease-out),_color_var(--duration-fast)_var(--ease-out)]"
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
                <DropdownMenuTrigger
                  aria-label={
                    librarySearch
                      ? `${session.account.username.slice(0, 2).toUpperCase()} ${session.account.username} account menu`
                      : undefined
                  }
                  className="user-trigger [&:hover]:bg-(--color-secondary) [&:hover]:border-(--color-input-border) [&:active]:[transform:scale(0.97)] [&_.avatar]:w-6 [&_.avatar]:h-6 inline-flex items-center gap-2 h-[var(--topbar-control-height)] [border:1px_solid_var(--color-border)] rounded-[var(--radius-control)] bg-(--color-surface-raised) text-(--color-text) p-[0_10px] text-[0.85rem] font-semibold cursor-pointer [transition:background-color_var(--duration-fast)_var(--ease-out),_border-color_var(--duration-fast)_var(--ease-out),_color_var(--duration-fast)_var(--ease-out),_box-shadow_var(--duration-fast)_var(--ease-out),_transform_var(--duration-fast)_var(--ease-out)]"
                >
                  <span className="avatar grid place-items-center w-7.5 h-7.5 rounded-[50%] bg-(--color-primary) text-(--color-on-primary) text-[0.74rem] font-bold shrink-0">
                    {session.account.username.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="user-trigger-name max-w-30 overflow-hidden text-ellipsis whitespace-nowrap max-[700px]:max-w-20">
                    {session.account.username}
                  </span>
                  <ChevronDown size={14} aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="user-menu min-w-57.5 [&_.k-option]:flex [&_.k-option]:items-center [&_.k-option]:gap-2.5"
                >
                  <div className="user-menu-header flex items-center gap-2.5 p-[10px_12px] [&_strong]:block [&_strong]:text-[0.9rem] [&_strong]:leading-[1.25] [&_small]:block [&_small]:text-[0.76rem]">
                    <span className="avatar grid place-items-center w-7.5 h-7.5 rounded-[50%] bg-(--color-primary) text-(--color-on-primary) text-[0.74rem] font-bold shrink-0">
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
                      <ChevronRight
                        size={14}
                        aria-hidden="true"
                        className="menu-chevron ml-auto [opacity:0.6]"
                      />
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
