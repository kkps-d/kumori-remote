import {
  Button,
  Spinner,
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
    <div className="field flex flex-col gap-[7px] mb-4.5 min-w-0 [&_input]:w-full [&_select]:w-full [&_select]:h-11.5 [&_select]:bg-(--color-surface-raised) [&_select]:text-(--color-text) [&_select]:[border:1px_solid_var(--color-input-border)] [&_select]:p-[0_12px] [&_select]:rounded-[12px]">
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
    <div className="field flex flex-col gap-[7px] mb-4.5 min-w-0 [&_input]:w-full [&_select]:w-full [&_select]:h-11.5 [&_select]:bg-(--color-surface-raised) [&_select]:text-(--color-text) [&_select]:[border:1px_solid_var(--color-input-border)] [&_select]:p-[0_12px] [&_select]:rounded-[12px]">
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
  children: ReactNode | ((close: () => void) => ReactNode);
  onClose: () => void;
}) {
  const [open, setOpen] = useState(true);
  const close = () => setOpen(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {typeof children === "function" ? children(close) : children}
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
  refreshing = false,
}: {
  error: string;
  updated?: Date;
  onRefresh: () => void;
  compact?: boolean;
  refreshing?: boolean;
}) {
  const stale = updated && Date.now() - updated.getTime() > 45000;
  return (
    <div
      className={`freshness min-h-9 flex items-center justify-start gap-1.5 m-[12px_0_18px] text-(--color-text-secondary) text-[0.78rem] [&_.k-notice]:[flex:1] [&_button]:text-[0.78rem]${compact ? " freshness--compact [&.freshness--compact]:min-h-0 [&.freshness--compact]:m-0 [&.freshness--compact]:justify-end [&.freshness--compact]:gap-1.5" : ""}`}
    >
      {error || stale ? (
        <Notice variant="warning" role="status">
          Showing the last available information. {error || "Observations are stale."}
        </Notice>
      ) : (
        <span className="freshness-label inline-flex items-center gap-1.5">
          {updated ? `Updated ${updated.toLocaleTimeString()}` : "Loading…"}
        </span>
      )}
      <button
        type="button"
        className="freshness-refresh"
        aria-label="Refresh"
        title="Refresh"
        onClick={onRefresh}
        aria-busy={refreshing || undefined}
      >
        <RefreshCw
          size={13}
          aria-hidden="true"
          className={refreshing ? "refresh-icon--active" : undefined}
        />
      </button>
    </div>
  );
}

export function LoadingIndicator({ label }: { label: string }) {
  return (
    <div className="page-loading" role="status" aria-label={label}>
      <Spinner />
    </div>
  );
}

export function Empty({
  title,
  loading = false,
  icon,
  action,
  children,
}: {
  title: string;
  loading?: boolean;
  icon?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  if (loading) return <LoadingIndicator label={title} />;
  return (
    <div className="empty p-[56px_20px] text-center text-(--color-text-secondary) max-w-130 m-[24px_auto] [&_p]:ml-auto [&_p]:mr-auto [&_p]:mb-0">
      {icon && (
        <div
          className="empty-icon inline-grid place-items-center w-14 h-14 rounded-[16px] [border:1px_solid_var(--color-border)] bg-(--color-surface-raised) text-(--color-text-secondary) mb-4.5"
          aria-hidden="true"
        >
          {icon}
        </div>
      )}
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action && <div className="empty-action mt-6 flex justify-center">{action}</div>}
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
    preparing: "Preparing",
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
  if (state === "preparing" || state === "starting" || state === "pending" || state === "accepted")
    return "starting";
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
    if (!failed || attempt >= 3) return;
    const timer = setTimeout(() => {
      setFailed(false);
      setAttempt((v) => v + 1);
    }, 10000);
    return () => clearTimeout(timer);
  }, [failed, attempt]);
  const hue = Array.from(name).reduce(
    (hash, letter) => (hash * 31 + letter.charCodeAt(0)) % 360,
    0,
  );
  return (
    <div
      className={
        className
          ? `cover [aspect-ratio:16/9] rounded-[14px] [background:radial-gradient(circle_at_18%_15%,_hsl(var(--cover-hue,_195)_48%_36%),_transparent_65%),_radial-gradient(_circle_at_86%_88%,_hsl(calc(var(--cover-hue,_195)_+_60)_36%_30%),_transparent_65%_),_#1a262c] flex justify-center items-center overflow-hidden [&_img]:w-full [&_img]:h-full [&_img]:object-cover [&_img]:[object-position:center_25%] [&_img]:[transition:transform_var(--duration-enter,_280ms)_var(--ease-out)] [&_>_span]:[font-family:'Fredoka',_sans-serif] [&_>_span]:text-[clamp(1.35rem,_2.6vw,_2.2rem)] [&_>_span]:font-medium [&_>_span]:[color:#f4f7f8] [&_>_span]:text-center [&_>_span]:p-[0_16px] ${className}`
          : "cover [aspect-ratio:16/9] rounded-[14px] [background:radial-gradient(circle_at_18%_15%,_hsl(var(--cover-hue,_195)_48%_36%),_transparent_65%),_radial-gradient(_circle_at_86%_88%,_hsl(calc(var(--cover-hue,_195)_+_60)_36%_30%),_transparent_65%_),_#1a262c] flex justify-center items-center overflow-hidden [&_img]:w-full [&_img]:h-full [&_img]:object-cover [&_img]:[object-position:center_25%] [&_img]:[transition:transform_var(--duration-enter,_280ms)_var(--ease-out)] [&_>_span]:[font-family:'Fredoka',_sans-serif] [&_>_span]:text-[clamp(1.35rem,_2.6vw,_2.2rem)] [&_>_span]:font-medium [&_>_span]:[color:#f4f7f8] [&_>_span]:text-center [&_>_span]:p-[0_16px]"
      }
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
  className = "tab-indicator absolute top-0 left-0 z-0 pointer-events-none [will-change:transform,_width,_height]",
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
