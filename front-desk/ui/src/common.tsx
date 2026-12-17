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
import type { ComponentProps, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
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
}: {
  error: string;
  updated?: Date;
  onRefresh: () => void;
}) {
  return (
    <div className="freshness">
      {error ? (
        <Notice variant="warning" role="status">
          Showing the last available information. {error}
        </Notice>
      ) : (
        <span>{updated ? `Updated ${updated.toLocaleTimeString()}` : "Loading…"}</span>
      )}
      <Button variant="quiet" size="compact" onClick={onRefresh}>
        Refresh
      </Button>
    </div>
  );
}
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p>{children}</p>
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
export function Cover({ url, name }: { url?: string; name: string }) {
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
  return (
    <div className="cover">
      {url && !failed ? (
        <img
          src={`${url}${attempt ? `?retry=${attempt}` : ""}`}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <span aria-hidden="true">
          {name
            .split(" ")
            .slice(0, 2)
            .map((s) => s[0])
            .join("")}
        </span>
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
