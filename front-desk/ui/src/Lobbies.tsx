import { Button, Input, Notice } from "@kumori/ui";
import { Copy, LoaderCircle, Plus, Search, UserRound, Users } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { api, usePoll } from "./api";
import { Empty, ErrorNotice, Field, Modal } from "./common";

type Room = {
  name: string;
  code: string;
  memberCount: number;
  passwordRequired: boolean;
};

type Membership = Room & { members: string[]; leaving: boolean; ready: boolean };
type Directory = {
  enabled: boolean;
  lobbies: Room[];
  membership: Membership | null;
};

type DialogState = { action: "create" } | { action: "join"; room: Room };
type LobbyAction = "create" | "join" | "leave";
type LobbyActionBody = {
  code?: string;
  name?: FormDataEntryValue | null;
  password?: FormDataEntryValue | null;
};
const lobbiesPath = "/api/v1/lobbies";

function LobbySpinner() {
  return (
    <LoaderCircle size={16} aria-hidden="true" className="shrink-0 motion-safe:animate-spin" />
  );
}

function PlayerCount({ count }: { count: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs tabular-nums">
      <UserRound size={14} aria-hidden="true" />
      {count}
      <span className="sr-only"> {count === 1 ? "player" : "players"}</span>
    </span>
  );
}

export function Lobbies({ username }: { username: string }) {
  const { data, error: fetchError, refresh, replace } = usePoll<Directory>(lobbiesPath);
  const [search, setSearch] = useState("");
  const [selectedCode, setSelectedCode] = useState<string>();
  const [dialog, setDialog] = useState<DialogState>();
  const [pending, setPending] = useState<{
    action: LobbyAction;
    code?: string;
    leavingMembership?: Membership;
  }>();
  const busy = pending !== undefined;
  const [error, setError] = useState("");
  const [copyFeedback, setCopyFeedback] = useState<{ code: string; message: string }>();
  const membership = data?.membership ?? pending?.leavingMembership;
  const leaving = pending?.action === "leave" || !!membership?.leaving;
  const query = search.trim().toLowerCase();
  const rooms = (data?.lobbies ?? []).filter(
    (room) => room.name.toLowerCase().includes(query) || room.code.toLowerCase().includes(query),
  );

  const preferredCode = selectedCode ?? membership?.code;
  const selectedRoom = rooms.find((room) => room.code === preferredCode) ?? rooms[0];
  const selectedMembership = membership?.code === selectedRoom?.code ? membership : null;
  const memberCount = selectedMembership?.memberCount ?? selectedRoom?.memberCount ?? 0;
  const members = selectedMembership?.members ?? [];

  async function act(action: LobbyAction, body: LobbyActionBody, close?: () => void) {
    if (pending) return;
    setError("");
    setCopyFeedback(undefined);
    if (action === "leave" && membership) setSelectedCode(membership.code);
    setPending({
      action,
      code: body.code,
      leavingMembership: action === "leave" ? membership : undefined,
    });
    try {
      const updated = await api<Directory>(lobbiesPath + "/" + action, "POST", body);
      replace(updated);
      if (action !== "leave" && updated.membership) {
        setSelectedCode(updated.membership.code);
        if (action === "create") setSearch("");
      }
      close?.();
    } catch (err) {
      setError((err as Error).message);
      refresh();
    } finally {
      setPending(undefined);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, state: DialogState, close: () => void) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = form.get("lobby-password");
    if (state.action === "create") {
      void act("create", { name: form.get("lobby-name"), password }, close);
    } else {
      void act("join", { code: state.room.code, password }, close);
    }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopyFeedback({ code, message: "Lobby code copied." });
    } catch {
      setCopyFeedback({ code, message: "Couldn’t copy the lobby code." });
    }
  }

  const available = !!data?.enabled && !fetchError;
  const createButton = (
    <Button
      disabled={!!membership || busy || !available}
      className={membership ? "pointer-events-none" : undefined}
      onClick={() => {
        if (membership || busy || !available) return;
        setError("");
        setDialog({ action: "create" });
      }}
    >
      <Plus size={16} aria-hidden="true" /> Create lobby
    </Button>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-5 motion-safe:[animation:lobby-fade-in_var(--duration-normal)_var(--ease-out)]">
      {!dialog && <ErrorNotice error={error || fetchError} />}
      <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-3">
        <h1 className="m-0">Lobbies</h1>
        {membership ? (
          <span
            tabIndex={0}
            aria-describedby="create-lobby-disabled"
            className="group relative inline-flex cursor-not-allowed rounded-lg focus-visible:outline-2 focus-visible:outline-(--color-focus)"
          >
            {createButton}
            <span
              id="create-lobby-disabled"
              role="tooltip"
              className="invisible absolute end-0 top-full z-20 mt-2 w-max max-w-60 rounded-lg bg-(--color-accent-soft) px-3 py-2 text-start text-sm text-(--color-on-accent-soft) group-focus-visible:visible group-hover:visible"
            >
              Leave your current lobby before creating another.
            </span>
          </span>
        ) : (
          createButton
        )}
      </div>
      {!data && !fetchError && (
        <p role="status" className="muted flex items-center gap-2">
          <LobbySpinner /> Loading lobbies…
        </p>
      )}
      {data && !data.enabled && (
        <Empty icon={<Users size={26} aria-hidden="true" />} title="Lobbies unavailable">
          The execution authority hasn’t enabled lobby networking or is offline.
        </Empty>
      )}
      {data?.enabled && (
        <div
          className={`grid min-h-0 flex-1 grid-cols-1 gap-4 min-[701px]:grid-cols-[minmax(210px,1fr)_minmax(0,2fr)] min-[701px]:grid-rows-[minmax(0,1fr)] min-[701px]:gap-6 ${selectedRoom ? "grid-rows-[minmax(0,1fr)_minmax(0,1.4fr)]" : "grid-rows-[minmax(0,1fr)]"}`}
        >
          <div className="flex min-h-0 min-w-0 flex-col">
            <div className="relative mb-3 shrink-0 overflow-hidden [scrollbar-gutter:stable]">
              <Search
                size={17}
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-(--color-text-secondary)"
              />
              <Input
                className="w-full ps-10 focus-visible:-outline-offset-2"
                type="search"
                aria-label="Find a lobby by name or code"
                placeholder="Find by name or code"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setCopyFeedback(undefined);
                }}
              />
            </div>
            {rooms.length > 0 ? (
              <ul
                aria-label="Lobby directory"
                className="m-0 min-h-0 list-none overflow-y-auto overscroll-y-contain p-0 [scrollbar-gutter:stable]"
              >
                {rooms.map((room, index) => (
                  <li
                    key={room.code}
                    className="border-b border-(--color-border) motion-safe:[animation:lobby-fade-in_var(--duration-normal)_var(--ease-out)_backwards]"
                    style={{ animationDelay: `${Math.min(index, 5) * 20}ms` }}
                  >
                    <button
                      type="button"
                      aria-current={selectedRoom?.code === room.code ? "true" : undefined}
                      aria-controls="lobby-details"
                      className="block w-full cursor-pointer border-s-2 border-transparent px-3 py-2 text-start transition-colors hover:bg-(--color-secondary) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-focus) aria-[current=true]:border-s-(--color-primary) aria-[current=true]:[background:color-mix(in_srgb,var(--color-primary)_12%,transparent)]"
                      onClick={() => {
                        setSelectedCode(room.code);
                        setError("");
                        setCopyFeedback(undefined);
                      }}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <strong className="min-w-0 wrap-anywhere">{room.name}</strong>
                        <PlayerCount count={room.memberCount} />
                      </span>
                      <code>{room.code}</code>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted" role="status">
                {query ? "No matching lobbies." : "No lobbies yet."}
              </p>
            )}
          </div>
          {selectedRoom && (
            <section
              id="lobby-details"
              key={selectedRoom.code}
              aria-labelledby="lobby-room-name"
              tabIndex={0}
              className="min-h-0 min-w-0 overflow-y-auto overscroll-y-contain [scrollbar-gutter:stable] border-t border-(--color-border) pt-4 motion-safe:[animation:lobby-fade-in_var(--duration-normal)_var(--ease-out)] min-[701px]:border-s min-[701px]:border-t-0 min-[701px]:ps-6 min-[701px]:pt-0"
            >
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <h2 className="mb-0 text-2xl wrap-anywhere" id="lobby-room-name">
                  {selectedRoom.name}
                </h2>
                {selectedMembership && (
                  <p role="status" className="muted flex items-center gap-2">
                    {selectedMembership.ready && !leaving ? (
                      <span
                        className="size-2 shrink-0 rounded-full bg-(--color-status-running-dot)"
                        aria-hidden="true"
                      />
                    ) : (
                      <LobbySpinner />
                    )}
                    {leaving && "Leaving lobby…"}
                    {!leaving &&
                      (selectedMembership.ready
                        ? "Lobby network ready"
                        : "Preparing lobby network…")}
                  </p>
                )}
              </div>
              {selectedRoom.passwordRequired && <p className="muted mt-1">Password required</p>}
              <div className="my-3 flex flex-wrap items-center gap-2">
                <Button onClick={() => void copyCode(selectedRoom.code)}>
                  <Copy size={16} aria-hidden="true" />
                  <span className="inline-flex items-baseline gap-2 leading-none">
                    <span>Copy code</span>
                    <code className="leading-none">{selectedRoom.code}</code>
                  </span>
                </Button>
                {selectedMembership && (
                  <Button
                    variant="quiet"
                    disabled={busy || leaving || !available}
                    onClick={() => void act("leave", {})}
                  >
                    {leaving && <LobbySpinner />}
                    {leaving ? "Leaving…" : "Leave lobby"}
                  </Button>
                )}
                {!membership && (
                  <Button
                    variant="secondary"
                    disabled={busy || !available}
                    onClick={() => {
                      setError("");
                      if (selectedRoom.passwordRequired)
                        setDialog({ action: "join", room: selectedRoom });
                      else void act("join", { code: selectedRoom.code });
                    }}
                  >
                    {pending?.action === "join" && pending.code === selectedRoom.code && (
                      <LobbySpinner />
                    )}
                    {pending?.action === "join" && pending.code === selectedRoom.code
                      ? "Joining…"
                      : "Join lobby"}
                  </Button>
                )}
              </div>
              {copyFeedback?.code === selectedRoom.code && (
                <Notice role="status">{copyFeedback.message}</Notice>
              )}
              <div className="flex items-center justify-between gap-2">
                <h3 className="m-0">Players</h3>
                <PlayerCount count={memberCount} />
              </div>
              {members.length > 0 && (
                <ul aria-label="Lobby members" className="m-0 mt-1 list-none p-0">
                  {members.map((name) => (
                    <li
                      key={name}
                      className="flex items-center gap-2.5 border-b border-(--color-border) py-2"
                    >
                      <span
                        aria-hidden="true"
                        className="grid size-10 shrink-0 place-items-center rounded-full bg-(--color-primary) text-sm font-bold text-(--color-on-primary)"
                      >
                        {name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 wrap-anywhere">{name}</span>
                      {name === username && <small className="ms-auto">You</small>}
                    </li>
                  ))}
                </ul>
              )}
              {memberCount === 0 && members.length === 0 && (
                <Empty title="No players" icon={<Users size={24} aria-hidden="true" />} />
              )}
              {memberCount > 0 && members.length === 0 && (
                <p className="muted mt-2">
                  {selectedMembership
                    ? "Player names are unavailable."
                    : "Join this lobby to see who’s in it."}
                </p>
              )}
              {selectedMembership && (
                <p className="muted mt-3">
                  {leaving
                    ? "Your stream can stay open while the lobby network disconnects."
                    : "New games you launch from Play join this lobby. Relaunch any game that’s already running."}
                </p>
              )}
              {membership && !selectedMembership && (
                <p className="muted">Leave {membership.name} to join another lobby.</p>
              )}
            </section>
          )}
        </div>
      )}
      {dialog && (
        <Modal
          title={dialog.action === "create" ? "Create a lobby" : `Join ${dialog.room.name}`}
          description={
            dialog.action === "create"
              ? "Share the lobby code so others can find it."
              : "Enter the room password."
          }
          onClose={() => {
            setDialog(undefined);
            setError("");
          }}
        >
          {(close) => (
            <form
              className="mt-4"
              autoComplete="off"
              onSubmit={(event) => submit(event, dialog, close)}
            >
              <ErrorNotice error={error} />
              {dialog.action === "create" && (
                <Field
                  label="Lobby name"
                  name="lobby-name"
                  autoComplete="off"
                  maxLength={60}
                  required
                />
              )}
              <Field
                label={dialog.action === "create" ? "Password (optional)" : "Password"}
                type="password"
                name="lobby-password"
                autoComplete={dialog.action === "create" ? "new-password" : "off"}
                maxLength={128}
                required={dialog.action === "join"}
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={close}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy || !available}>
                  {busy && <LobbySpinner />}
                  {dialog.action === "create" &&
                    (pending?.action === "create" ? "Creating…" : "Create lobby")}
                  {dialog.action === "join" &&
                    (pending?.action === "join" ? "Joining…" : "Join lobby")}
                </Button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </div>
  );
}
