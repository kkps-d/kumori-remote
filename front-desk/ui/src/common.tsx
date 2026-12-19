import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Label,
  Notice,
} from "@kumori/ui";
import { RefreshCw } from "lucide-react";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export function Field({
  label,
  hint,
  ...props
}: ComponentProps<typeof Input> & { label: string; hint?: string }) {
  const id = props.id ?? props.name ?? label.replaceAll(" ", "-");
  return (
    <div className="field">
      <Label htmlFor={id}>{label}</Label>
      <Input {...props} id={id} />
      {hint && <small>{hint}</small>}
    </div>
  );
}

export function SelectField({
  label,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = props.id ?? label.replaceAll(" ", "-");
  return (
    <div className="field">
      <Label htmlFor={id}>{label}</Label>
      <select {...props} id={id}>
        {children}
      </select>
    </div>
  );
}

export function Modal({
  title,
  description,
  children,
  onClose,
}: {
  title: string;
  description: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function ErrorNotice({ error }: { error?: string }) {
  return error ? (
    <Notice variant="error" role="alert">
      {error}
    </Notice>
  ) : null;
}

export function Freshness({
  error,
  updated,
  onRefresh,
  compact = false,
}: {
  error: string;
  updated?: Date;
  onRefresh: () => void;
  compact?: boolean;
}) {
  const stale = updated && Date.now() - updated.getTime() > 45000;
  return (
    <div className={`freshness${compact ? " freshness--compact" : ""}`}>
      {error || stale ? (
        <Notice variant="warning" role="status">
          Showing the last available information. {error || "Observations are stale."}
        </Notice>
      ) : (
        <span className="freshness-label">
          <RefreshCw size={13} aria-hidden="true" />
          {updated ? `Updated ${updated.toLocaleTimeString()}` : "Loading…"}
        </span>
      )}
      <Button variant="quiet" size="compact" onClick={onRefresh}>
        Refresh
      </Button>
    </div>
  );
}

export function Empty({
  title,
  icon,
  action,
  children,
}: {
  title: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      {icon && (
        <div className="empty-icon" aria-hidden="true">
          {icon}
        </div>
      )}
      <h2>{title}</h2>
      <p>{children}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function stateLabel(state: string | undefined) {
  const names: Record<string, string> = {
    pending: "Launch requested",
    accepted: "Accepted",
    pendingStop: "Stop requested",
    recoveryFault: "Needs operator attention",
    cancelled: "Cancelled",
    rejected: "Launch declined",
    starting: "Starting",
    running: "Running",
    stopping: "Stopping",
    stopped: "Stopped",
    failed: "Failed",
  };
  return names[state ?? ""] ?? "Waiting for confirmation";
}

export type StateTone = "running" | "starting" | "stopping" | "error" | "neutral";

export function stateTone(state: string | undefined): StateTone {
  if (state === "running") return "running";
  if (state === "starting" || state === "pending" || state === "accepted") return "starting";
  if (state === "stopping" || state === "pendingStop") return "stopping";
  if (state === "failed" || state === "rejected" || state === "recoveryFault") return "error";
  return "neutral";
}

export function humanCheckName(name: string) {
  const labels: Record<string, string> = {
    docker: "Docker",
    softwareStorage: "Software storage",
    playerStorage: "Player storage",
    gpu: "GPU",
  };
  if (labels[name]) return labels[name];
  const spaced = name.replace(/([a-z])([A-Z])/g, "$1 $2");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export const terminal = (state: string) =>
  ["stopped", "failed", "cancelled", "rejected"].includes(state);

export function bytes(value: number | null | undefined) {
  return value == null ? "Unavailable" : `${(value / 1073741824).toFixed(1)} GiB`;
}

export function age(date: string | undefined) {
  if (!date || !Number.isFinite(Date.parse(date)) || Date.parse(date) <= 0) return "Not observed";
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(date)) / 1000));
  return seconds < 60 ? `${seconds}s ago` : `${Math.floor(seconds / 60)}m ago`;
}

export function Cover({
  url,
  name,
  className,
}: {
  url?: string;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setFailed(false);
    setAttempt(0);
  }, [url]);
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => {
      setFailed(false);
      setAttempt((v) => v + 1);
    }, 10000);
    return () => clearTimeout(timer);
  }, [failed]);
  const hue = Array.from(name).reduce(
    (hash, letter) => (hash * 31 + letter.charCodeAt(0)) % 360,
    0,
  );
  return (
    <div
      className={className ? `cover ${className}` : "cover"}
      style={{ "--cover-hue": `${hue}` } as CSSProperties}
    >
      {url && !failed ? (
        <img
          src={`${url}${attempt ? `?retry=${attempt}` : ""}`}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <span aria-hidden="true">{name}</span>
      )}
    </div>
  );
}

export function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  async function run(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (mounted.current) {
        setError((e as Error).message);
        const status = (e as { status?: number }).status;
        setUncertain(status === 0 || (!!status && status >= 500));
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return { busy, error, uncertain, run };
}

/**
 * Sliding active-tab indicator that tracks the currently active item inside a
 * horizontal or vertical tab container without animating on initial mount.
 */
export function SlidingIndicator({
  activeKey,
  selector = '[aria-current="page"], [aria-pressed="true"]',
  className = "tab-indicator",
}: {
  activeKey: string | number | boolean;
  selector?: string;
  className?: string;
}) {
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number }>();
  const [animated, setAnimated] = useState(false);

  useLayoutEffect(() => {
    const container = indicatorRef.current?.parentElement;
    if (!container) return;

    const measure = () => {
      const active = container.querySelector<HTMLElement>(selector);
      if (!active) {
        setRect(undefined);
        delete container.dataset.indicatorReady;
        return;
      }
      const next = {
        left: active.offsetLeft,
        top: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
      };
      setRect((prev) =>
        prev &&
        prev.left === next.left &&
        prev.top === next.top &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next,
      );
      container.dataset.indicatorReady = "true";
    };

    measure();

    let rafId: number | undefined;
    if (!animated) {
      rafId = requestAnimationFrame(() => setAnimated(true));
    }

    const observer = new ResizeObserver(measure);
    observer.observe(container);
    const active = container.querySelector<HTMLElement>(selector);
    if (active) observer.observe(active);

    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) measure();
    });

    return () => {
      cancelled = true;
      if (rafId !== undefined) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [activeKey, selector, animated]);

  return (
    <span
      ref={indicatorRef}
      className={className}
      aria-hidden="true"
      data-animated={animated ? "true" : undefined}
      style={
        rect
          ? {
              transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
            }
          : { opacity: 0 }
      }
    />
  );
}
