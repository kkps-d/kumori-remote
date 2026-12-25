import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "./types";
let csrf = "";
let accountId = "";
export class APIError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export function setSession(session: Session | null) {
  if (csrf !== (session?.csrfToken ?? "")) window.dispatchEvent(new Event("viewer-dispose"));
  csrf = session?.csrfToken ?? "";
  const next = session?.account.accountId ?? "";
  if (next !== accountId) {
    // Storage is account-scoped: keep uncertain keys across expiry/sign-in.
    accountId = next;
    const restored = pendingActions();
    if (restored.length) writePending(restored.map((item) => ({ ...item, sending: false })));
  }
}
async function request<T>(path: string, method = "GET", body?: unknown, key?: string): Promise<T> {
  const token = csrf;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        ...(method !== "GET" ? { "X-CSRF-Token": token } : {}),
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new APIError(
      "Could not reach the front desk. Check your connection; the action may still have been received.",
      0,
    );
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    if (
      response.status === 401 &&
      token === csrf &&
      path !== "/api/v1/auth/login" &&
      path !== "/api/v1/auth/session"
    )
      window.dispatchEvent(new Event("session-expired"));
    throw new APIError(
      data?.error ?? "The front desk could not complete this request.",
      response.status,
    );
  }
  return data as T;
}
const reads = new Map<string, Promise<unknown>>();
const readIdentity = (path: string) => accountId + ":" + csrf + ":" + path;
export function api<T>(path: string, method = "GET", body?: unknown, key?: string): Promise<T> {
  if (method !== "GET") return request<T>(path, method, body, key);
  const identity = readIdentity(path);
  const existing = reads.get(identity);
  if (existing) return existing as Promise<T>;
  const pending = request<T>(path).finally(() => {
    if (reads.get(identity) === pending) reads.delete(identity);
  });
  reads.set(identity, pending);
  return pending;
}
export function usePoll<T>(path: string, interval = 2000) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState<Date>();
  const [refreshing, setRefreshing] = useState(false);
  const [generation, setGeneration] = useState(0);
  const revision = useRef(0);
  const refresh = useCallback(() => setGeneration((v) => v + 1), []);
  const identity = readIdentity(path);
  const replace = (next: T) => {
    // An in-flight read may describe the state before the mutation succeeded.
    revision.current++;
    reads.delete(identity);
    setData(next);
    setError("");
    setUpdated(new Date());
    refresh();
  };
  useEffect(() => {
    let active = true,
      busy = false;
    const load = async () => {
      if (busy) return;
      busy = true;
      setRefreshing(true);
      const startedAt = revision.current;
      try {
        const next = await api<T>(path);
        if (active && startedAt === revision.current) {
          setData(next);
          setError("");
          setUpdated(new Date());
        }
      } catch (e) {
        if (active && startedAt === revision.current) setError((e as Error).message);
      } finally {
        busy = false;
        if (active) setRefreshing(false);
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, interval);
    const focus = () => {
      if (!document.hidden) void load();
    };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [path, interval, generation]);
  return { data, error, updated, refreshing, refresh, replace };
}
export type Pending = {
  key: string;
  path: string;
  body: unknown;
  label: string;
  sending?: boolean;
};
const fallback = new Map<string, Pending[]>();
const storageKey = (owner: string) => `kumori-pending:${owner}`;
export function pendingActions(owner = accountId): Pending[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey(owner)) ?? "[]");
    if (!Array.isArray(stored)) return [];
    return stored.filter(
      (item): item is Pending =>
        !!item &&
        typeof item.key === "string" &&
        typeof item.path === "string" &&
        typeof item.label === "string" &&
        /^\/api\/v1(?:\/admin)?\/(?:play|workloads\/[A-Za-z0-9_.-]+\/stop)$/.test(item.path),
    );
  } catch {
    return fallback.get(owner) ?? [];
  }
}
function writePending(items: Pending[], owner = accountId) {
  fallback.set(owner, items);
  try {
    sessionStorage.setItem(storageKey(owner), JSON.stringify(items));
  } catch {
    /* Keep retries available in memory. */
  }
  window.dispatchEvent(new Event("actions-change"));
}
export async function retryAction(item: Pending) {
  const owner = accountId;
  writePending(
    pendingActions(owner).map((p) => (p.key === item.key ? { ...p, sending: true } : p)),
    owner,
  );
  try {
    const value = await api(item.path, "POST", item.body, item.key);
    writePending(
      pendingActions(owner).filter((p) => p.key !== item.key),
      owner,
    );
    return value;
  } catch (e) {
    if (
      e instanceof APIError &&
      e.status >= 400 &&
      e.status < 500 &&
      e.status !== 401 &&
      e.status !== 429
    )
      writePending(
        pendingActions(owner).filter((p) => p.key !== item.key),
        owner,
      );
    else
      writePending(
        pendingActions(owner).map((p) => (p.key === item.key ? { ...p, sending: false } : p)),
        owner,
      );
    throw e;
  }
}
export async function mutate(path: string, body: unknown, label: string) {
  const existing = pendingActions().find(
    (p) => p.path === path && JSON.stringify(p.body) === JSON.stringify(body),
  );
  const item = existing ?? { path, body, label, key: crypto.randomUUID(), sending: true };
  if (!existing) writePending([...pendingActions(), item]);
  return retryAction(item);
}

/** Capture this login's token; a late reply must never use a replacement login's token. */
export function streamRequest(base: URL): typeof fetch {
  const token = csrf;
  return async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
    validateStreamEndpoint(base, url);
    if (token !== csrf && init.method !== "DELETE")
      throw new Error("Your session ended. Sign in again.");
    const headers = new Headers(init.headers);
    if (!["GET", "HEAD"].includes(init.method ?? "GET")) headers.set("X-CSRF-Token", token);
    const response = await fetch(url, {
      ...init,
      headers,
      credentials: "same-origin",
      redirect: "error",
    });
    if (response.status === 401 && token === csrf)
      window.dispatchEvent(new Event("session-expired"));
    if (!response.ok && response.headers.get("Content-Type")?.includes("application/json")) {
      const data = await response.json().catch(() => null);
      const errorHeaders = new Headers(response.headers);
      errorHeaders.set("Content-Type", "text/plain; charset=utf-8");
      errorHeaders.delete("Content-Length");
      errorHeaders.delete("Content-Encoding");
      return new Response(data?.error ?? "The front desk could not open the stream.", {
        status: response.status,
        headers: errorHeaders,
      });
    }
    return response;
  };
}

export function validateStreamEndpoint(base: URL, url: URL) {
  if (
    url.origin !== location.origin ||
    !url.pathname.startsWith(base.pathname + "/") ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    throw new Error("Invalid stream endpoint.");
  }
}

export function validateStreamSessionEndpoint(base: URL, url: URL) {
  validateStreamEndpoint(base, url);
  const suffix = url.pathname.slice(base.pathname.length);
  if (!/^\/sessions\/[A-Za-z0-9_-]+$/.test(suffix))
    throw new Error("Invalid stream session endpoint.");
}
