import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Brand, Spinner, Button, Input, Label, Notice, ThemeToggle } from "@kumori/ui";
import {
  ArrowLeft,
  Box,
  Check,
  ChevronRight,
  Database,
  FileCode2,
  LogOut,
  Plus,
  Search,
} from "lucide-react";
import {
  APIError,
  blankDefinition,
  formatBytes,
  request,
  setCSRFToken,
  versionRoute,
  type Definition,
  type Operation,
  type Software,
  type SoftwareVersion,
  type Storage,
} from "./api";

function Field({
  label,
  children,
  help,
}: {
  label: string;
  children: (id: string) => ReactNode;
  help?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {help && <small>{help}</small>}
    </div>
  );
}

const stateLabels = {
  unpublished: "Unpublished",
  published: "Published",
  "missing-installation": "Installation missing",
};

export function App() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [software, setSoftware] = useState<Software[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [staging, setStaging] = useState<string[]>([]);
  const [storage, setStorage] = useState<Storage | null>(null);
  const [selection, setSelection] = useState<{ software: string; version: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<"library" | "storage">("library");
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(0);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");

  function showError(reason: unknown) {
    if (reason instanceof APIError && reason.status === 401) setSignedIn(false);
    setError(reason instanceof Error ? reason.message : "The operation failed. Please retry.");
  }

  async function refresh() {
    setRefreshing((count) => count + 1);
    try {
      const [records, tasks, directories, capacity] = await Promise.all([
        request<Software[]>("/software"),
        request<Operation[]>("/operations"),
        request<string[]>("/staging"),
        request<Storage>("/storage"),
      ]);
      setSoftware(records);
      setOperations(tasks);
      setStaging(directories);
      setStorage(capacity);
    } finally {
      setRefreshing((count) => count - 1);
    }
  }

  useEffect(() => {
    request<{ csrf_token: string }>("/session")
      .then((session) => {
        setCSRFToken(session.csrf_token);
        setSignedIn(true);
      })
      .catch((reason) => {
        setSignedIn(false);
        if (!(reason instanceof APIError && reason.status === 401)) showError(reason);
      });
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    let stopped = false;
    async function update() {
      try {
        await refresh();
      } catch (reason) {
        if (!stopped) showError(reason);
      }
    }
    void update();
    const timer = setInterval(() => {
      void update();
    }, 3000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [signedIn]);

  async function perform(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      await refresh();
      setNotice(message);
      return null;
    } catch (reason) {
      showError(reason);
      return reason instanceof Error ? reason : new Error("The operation failed. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  async function login(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const session = await request<{ csrf_token: string }>("/login", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      setCSRFToken(session.csrf_token);
      setPassword("");
      setSignedIn(true);
    } catch (reason) {
      showError(reason);
    } finally {
      setBusy(false);
    }
  }

  const selectedSoftware = software.find((entry) => entry.software_id === selection?.software);
  const selectedVersion = selectedSoftware?.versions.find(
    (entry) => entry.definition.software_version === selection?.version,
  );
  const filesystemBusy = operations.some((operation) => operation.status === "running");
  const blocked = busy || filesystemBusy;
  let detailContent: ReactNode;
  if (creating) {
    detailContent = (
      <DefinitionEditor
        key="create"
        definition={blankDefinition()}
        creating
        busy={blocked}
        onError={showError}
        onCancel={() => setCreating(false)}
        onSave={async (definition) => {
          const failure = await perform(async () => {
            await request("/software", {
              method: "POST",
              body: JSON.stringify(definition),
            });
            setSelection({
              software: definition.software_id,
              version: definition.software_version,
            });
            setCreating(false);
          }, "Software added. Stage its installation to publish it.");
          if (failure) throw failure;
        }}
      />
    );
  } else if (selectedSoftware && selectedVersion) {
    detailContent = (
      <SoftwareDetails
        key={`${selectedSoftware.software_id}/${selectedVersion.definition.software_version}`}
        software={selectedSoftware}
        version={selectedVersion}
        staging={staging}
        busy={blocked}
        operations={operations}
        onSelectVersion={(version) =>
          setSelection({ software: selectedSoftware.software_id, version })
        }
        onError={showError}
        onPerform={perform}
        onRemoved={() => setSelection(null)}
      />
    );
  } else {
    detailContent = (
      <div className="library-empty">
        <FileCode2 size={44} aria-hidden="true" />
        <h2>Build once. Share across your nodes.</h2>
        <p>
          Add a software definition, connect its runtime image and publish a read-only installation.
        </p>
        <Button onClick={() => setCreating(true)}>
          <Plus size={18} aria-hidden="true" />
          Add software
        </Button>
        <p className="muted">
          Game files are supplied separately. Player data stays with node-plexus.
        </p>
      </div>
    );
  }

  return (
    <div className="repository">
      <header className="site-header">
        <Brand href="/" />
        <span className="product-name">Container repository</span>
        <div className="header-actions">
          <ThemeToggle iconOnly />
          {signedIn && (
            <Button
              variant="quiet"
              size="compact"
              onClick={() => {
                void request("/logout", { method: "POST" })
                  .then(() => {
                    setSignedIn(false);
                    setCSRFToken("");
                    setSoftware([]);
                  })
                  .catch(showError);
              }}
            >
              <LogOut size={16} aria-hidden="true" /> Sign out
            </Button>
          )}
        </div>
      </header>
      {signedIn === null && (
        <main className="login">
          <p role="status" className="k-loading-status">
            <Spinner />
            Connecting to the repository…
          </p>
        </main>
      )}
      {signedIn === false && (
        <main className="login">
          <Box className="login-icon" size={40} aria-hidden="true" />
          <h1>Your software library.</h1>
          <p>Sign in to manage runtime images and shared installations.</p>
          <form onSubmit={login}>
            <Field label="Admin password">
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  autoFocus
                />
              )}
            </Field>
            {error && (
              <Notice variant="error" role="alert">
                {error}
              </Notice>
            )}
            <Button loading={busy} type="submit" disabled={busy}>
              Sign in
              <ChevronRight size={18} aria-hidden="true" />
            </Button>
          </form>
          <small>Administration for your local network.</small>
        </main>
      )}
      {signedIn && (
        <>
          <nav className="primary-nav" aria-label="Repository">
            <button
              aria-current={view === "library" ? "page" : undefined}
              onClick={() => setView("library")}
            >
              <Box size={18} aria-hidden="true" />
              Software library
            </button>
            <button
              aria-current={view === "storage" ? "page" : undefined}
              onClick={() => setView("storage")}
            >
              <Database size={18} aria-hidden="true" />
              Storage & operations
              <span
                style={{ display: "inline-grid", width: "1em", height: "1em" }}
                role="status"
                aria-label={filesystemBusy || refreshing > 0 ? "Loading repository" : undefined}
              >
                {(filesystemBusy || refreshing > 0) && <Spinner />}
              </span>
            </button>
          </nav>
          <div className="messages">
            {error && (
              <Notice variant="error" role="alert">
                {error}
                <Button variant="quiet" size="compact" onClick={() => setError("")}>
                  Dismiss
                </Button>
              </Notice>
            )}
            {notice && (
              <Notice role="status">
                <Check size={18} aria-hidden="true" />
                {notice}
                <Button variant="quiet" size="compact" onClick={() => setNotice("")}>
                  Dismiss
                </Button>
              </Notice>
            )}
          </div>
          {view === "storage" ? (
            <StorageView
              storage={storage}
              staging={staging}
              operations={operations}
              onRefresh={() => {
                void refresh().catch(showError);
              }}
            />
          ) : (
            <main className="library-layout">
              <aside className="library-sidebar">
                <div className="section-heading">
                  <h1>Software</h1>
                  <Button
                    size="compact-icon"
                    aria-label="Add software"
                    onClick={() => {
                      setCreating(true);
                      setSelection(null);
                      setError("");
                      setNotice("");
                    }}
                  >
                    <Plus size={20} />
                  </Button>
                </div>
                <Field label="Search software">
                  {(id) => (
                    <div className="search-field">
                      <Search size={16} aria-hidden="true" />
                      <Input
                        id={id}
                        value={search}
                        placeholder="Name or identifier"
                        onChange={(event) => setSearch(event.target.value)}
                      />
                    </div>
                  )}
                </Field>
                <div className="software-list">
                  {software
                    .filter(
                      (entry) =>
                        entry.software_id.toLowerCase().includes(search.toLowerCase()) ||
                        entry.versions.some((version) =>
                          version.definition.software_name
                            .toLowerCase()
                            .includes(search.toLowerCase()),
                        ),
                    )
                    .map((entry) => {
                      const active =
                        entry.versions.find(
                          (version) => version.definition.software_version === entry.active_version,
                        ) ?? entry.versions[0];
                      return (
                        <button
                          key={entry.software_id}
                          className="software-row"
                          aria-current={
                            entry.software_id === selection?.software ? "true" : undefined
                          }
                          onClick={() => {
                            setCreating(false);
                            setSelection({
                              software: entry.software_id,
                              version: active.definition.software_version,
                            });
                            setNotice("");
                          }}
                        >
                          <span className="software-thumbnail">
                            {active.definition.cover_image ? (
                              <img src={active.definition.cover_image} alt="" />
                            ) : (
                              <Box size={24} aria-hidden="true" />
                            )}
                          </span>
                          <span>
                            <strong>{active.definition.software_name}</strong>
                            <small>
                              {entry.active_version
                                ? `Version ${entry.active_version}`
                                : "No active version"}
                            </small>
                          </span>
                          <ChevronRight size={16} aria-hidden="true" />
                        </button>
                      );
                    })}
                </div>
                {software.length === 0 && (
                  <p className="sidebar-hint">Your library starts with a software definition.</p>
                )}
              </aside>
              <section className="detail-area" aria-label="Software details">
                {detailContent}
              </section>
            </main>
          )}
        </>
      )}
    </div>
  );
}

type EditorProps = {
  definition: Definition;
  creating?: boolean;
  busy: boolean;
  onSave: (definition: Definition) => Promise<void>;
  onError: (reason: unknown) => void;
  onCancel: () => void;
};

function DefinitionEditor({
  definition,
  creating = false,
  busy,
  onSave,
  onError,
  onCancel,
}: EditorProps) {
  const [draft, setDraft] = useState(() => structuredClone(definition));
  const [yaml, setYAML] = useState("");
  const [mode, setMode] = useState<"form" | "yaml">("form");
  const [environmentText, setEnvironmentText] = useState(
    Object.entries(definition.launch_profile.environment)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n"),
  );
  const [loading, setLoading] = useState(false);
  const [uploadingArtwork, setUploadingArtwork] = useState<string | null>(null);
  const [localError, setLocalError] = useState("");
  const errorSummary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (localError) errorSummary.current?.focus();
  }, [localError]);
  function reportEditorError(reason: unknown) {
    setLocalError(
      reason instanceof Error ? reason.message : "Definition was not saved. Please retry.",
    );
    onError(reason);
  }
  function change<K extends keyof Definition>(key: K, value: Definition[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }
  async function uploadArtwork(
    field: "cover_image" | "alternate_image",
    label: string,
    file: File,
  ) {
    setLocalError("");
    setUploadingArtwork(label);
    try {
      const result = await request<{ artwork_url: string }>("/artwork", {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      change(field, result.artwork_url);
    } catch (reason) {
      reportEditorError(reason);
    } finally {
      setUploadingArtwork(null);
    }
  }
  async function loadYAML() {
    setLocalError("");
    setLoading(true);
    try {
      const parsed = await request<Definition>("/validate", {
        method: "POST",
        headers: { "Content-Type": "application/yaml" },
        body: yaml,
      });
      if (
        !creating &&
        (parsed.software_id !== definition.software_id ||
          parsed.software_version !== definition.software_version)
      )
        throw new Error(
          "Keep this entry's software ID and version. Use Create version to add another.",
        );
      setDraft(parsed);
      setEnvironmentText(
        Object.entries(parsed.launch_profile.environment)
          .map(([key, value]) => `${key}=${value}`)
          .join("\n"),
      );
      setMode("form");
    } catch (reason) {
      reportEditorError(reason);
    } finally {
      setLoading(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setLocalError("");
    try {
      const environment: Record<string, string> = {};
      for (const line of environmentText.split("\n").filter((line) => line.trim())) {
        const separator = line.indexOf("=");
        if (separator < 1) throw new Error("Each environment entry needs a NAME=value pair.");
        environment[line.slice(0, separator)] = line.slice(separator + 1);
      }
      const value = {
        ...draft,
        launch_profile: { ...draft.launch_profile, environment },
      };
      const valid = await request<Definition>("/validate", {
        method: "POST",
        body: JSON.stringify(value),
      });
      await onSave(valid);
    } catch (reason) {
      reportEditorError(reason);
    }
  }
  return (
    <div className="editor">
      <div className="detail-heading">
        <div>
          <h2>{creating ? "Add software" : "Edit definition"}</h2>
          <p>Describe the runtime, mounts and launch defaults.</p>
        </div>
        <Button variant="quiet" onClick={onCancel}>
          <ArrowLeft size={16} aria-hidden="true" />
          Back
        </Button>
      </div>
      <div className="editor-mode">
        <Button variant={mode === "form" ? "secondary" : "quiet"} onClick={() => setMode("form")}>
          Form
        </Button>
        <Button variant={mode === "yaml" ? "secondary" : "quiet"} onClick={() => setMode("yaml")}>
          Import YAML
        </Button>
      </div>
      {mode === "yaml" ? (
        <div className="yaml-import">
          <Field
            label="YAML definition"
            help="Import a shared definition or an exported entry. Loading it does not save changes."
          >
            {(id) => (
              <textarea
                id={id}
                className="code-input"
                rows={20}
                value={yaml}
                onChange={(event) => setYAML(event.target.value)}
              />
            )}
          </Field>
          <Field label="Choose a YAML file">
            {(id) => (
              <input
                id={id}
                type="file"
                accept=".yaml,.yml,.json"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void file.text().then(setYAML).catch(onError);
                }}
              />
            )}
          </Field>
          <Button
            loading={loading}
            disabled={loading || !yaml}
            onClick={() => {
              void loadYAML();
            }}
          >
            Load into form
          </Button>
        </div>
      ) : (
        <form onSubmit={save}>
          <fieldset>
            <legend>Software</legend>
            <div className="field-grid">
              <Field label="Software name">
                {(id) => (
                  <Input
                    id={id}
                    value={draft.software_name}
                    required
                    maxLength={200}
                    onChange={(event) => change("software_name", event.target.value)}
                  />
                )}
              </Field>
              <Field label="Software ID">
                {(id) => (
                  <Input
                    id={id}
                    value={draft.software_id}
                    required
                    readOnly={!creating}
                    pattern="[a-zA-Z0-9][a-zA-Z0-9._-]*"
                    onChange={(event) => change("software_id", event.target.value)}
                  />
                )}
              </Field>
              <Field label="Software version">
                {(id) => (
                  <Input
                    id={id}
                    value={draft.software_version}
                    required
                    readOnly={!creating}
                    onChange={(event) => change("software_version", event.target.value)}
                  />
                )}
              </Field>
              <Field label="Software platform">
                {(id) => (
                  <Input
                    id={id}
                    value={draft.software_platform}
                    required
                    onChange={(event) => change("software_platform", event.target.value)}
                  />
                )}
              </Field>
            </div>
            <Field label="Description">
              {(id) => (
                <textarea
                  id={id}
                  rows={3}
                  value={draft.description}
                  onChange={(event) => change("description", event.target.value)}
                />
              )}
            </Field>
            <div className="field-grid artwork-fields">
              {(
                [
                  {
                    field: "cover_image",
                    label: "Cover image",
                    help: "Portrait artwork for the software listing.",
                  },
                  {
                    field: "alternate_image",
                    label: "Alternate image",
                    help: "Optional secondary artwork, such as disc art.",
                  },
                ] as const
              ).map(({ field, label, help }) => (
                <div key={field} className="artwork-field">
                  <Field
                    label={`${label} URL`}
                    help={`${help} Use an HTTPS URL or upload below. Clear the URL to remove it.`}
                  >
                    {(id) => (
                      <Input
                        id={id}
                        value={draft[field]}
                        disabled={uploadingArtwork !== null}
                        onChange={(event) => change(field, event.target.value)}
                      />
                    )}
                  </Field>
                  <Field
                    label={`Upload ${label.toLowerCase()}`}
                    help="PNG, JPEG, GIF or WebP, up to 5 MiB."
                  >
                    {(id) => (
                      <input
                        id={id}
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        disabled={uploadingArtwork !== null || busy}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.currentTarget.value = "";
                          if (file) void uploadArtwork(field, label, file);
                        }}
                      />
                    )}
                  </Field>
                  {draft[field] && (
                    <img className="artwork-preview" src={draft[field]} alt={`${label} preview`} />
                  )}
                </div>
              ))}
            </div>
            {uploadingArtwork && (
              <p role="status" className="k-loading-status">
                <Spinner />
                Uploading {uploadingArtwork.toLowerCase()}…
              </p>
            )}
          </fieldset>
          <fieldset>
            <legend>Runtime & mounts</legend>
            <div className="field-grid">
              <Field label="Runtime image">
                {(id) => (
                  <Input
                    id={id}
                    placeholder="registry.example.com/kumori/game@sha256:…"
                    pattern="[^ ]+@sha256:[a-f0-9]{64}"
                    value={draft.container_image}
                    required
                    onChange={(event) => change("container_image", event.target.value)}
                  />
                )}
              </Field>
              <Field label="Execution environment">
                {(id) => (
                  <Input
                    id={id}
                    value={draft.execution_environment}
                    required
                    onChange={(event) => change("execution_environment", event.target.value)}
                  />
                )}
              </Field>
              {draft.mounts.map((mount, index) => (
                <Field
                  key={mount.purpose}
                  label={
                    mount.purpose === "software"
                      ? "Read-only software mount"
                      : "Writable player mount"
                  }
                >
                  {(id) => (
                    <Input
                      id={id}
                      value={mount.container_path}
                      required
                      onChange={(event) =>
                        change(
                          "mounts",
                          draft.mounts.map((entry, i) =>
                            i === index ? { ...entry, container_path: event.target.value } : entry,
                          ),
                        )
                      }
                    />
                  )}
                </Field>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Launch defaults</legend>
            <div className="field-grid four-columns">
              {(
                [
                  ["width_px", "Width (px)", 320, 16384],
                  ["height_px", "Height (px)", 240, 16384],
                  ["frames_per_second", "Frame rate (fps)", 1, 240],
                ] as const
              ).map(([key, label, min, max]) => (
                <Field key={key} label={label}>
                  {(id) => (
                    <Input
                      id={id}
                      type="number"
                      min={min}
                      max={max}
                      value={draft.launch_profile[key]}
                      onChange={(event) =>
                        change("launch_profile", {
                          ...draft.launch_profile,
                          [key]: Number(event.target.value),
                        })
                      }
                      required
                    />
                  )}
                </Field>
              ))}
              <Field label="Quality preset">
                {(id) => (
                  <Input
                    id={id}
                    value={draft.launch_profile.quality_preset}
                    onChange={(event) =>
                      change("launch_profile", {
                        ...draft.launch_profile,
                        quality_preset: event.target.value,
                      })
                    }
                  />
                )}
              </Field>
            </div>
            <Field label="Launch arguments" help="One argument per line.">
              {(id) => (
                <textarea
                  id={id}
                  rows={2}
                  value={draft.launch_profile.arguments.join("\n")}
                  onChange={(event) =>
                    change("launch_profile", {
                      ...draft.launch_profile,
                      arguments: event.target.value.split("\n").filter(Boolean),
                    })
                  }
                />
              )}
            </Field>
            <Field label="Environment" help="One NAME=value entry per line.">
              {(id) => (
                <textarea
                  id={id}
                  className="code-input"
                  rows={3}
                  value={environmentText}
                  onChange={(event) => setEnvironmentText(event.target.value)}
                />
              )}
            </Field>
          </fieldset>
          <fieldset>
            <legend>Resource estimates</legend>
            <p className="muted">
              Estimates for these launch settings. Zero means not yet estimated.
            </p>
            <div className="field-grid four-columns">
              {(
                [
                  ["cpu_cores", "CPU cores"],
                  ["memory_gib", "Memory (GiB)"],
                  ["graphics_memory_gib", "Graphics memory (GiB)"],
                  ["installation_gib", "Installation (GiB)"],
                ] as const
              ).map(([key, label]) => (
                <Field key={key} label={label}>
                  {(id) => (
                    <Input
                      id={id}
                      type="number"
                      min={0}
                      step="any"
                      value={draft.resource_estimates[key]}
                      onChange={(event) =>
                        change("resource_estimates", {
                          ...draft.resource_estimates,
                          [key]: Number(event.target.value),
                        })
                      }
                      required
                    />
                  )}
                </Field>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Build & preparation guide</legend>
            <Field label="Instructions">
              {(id) => (
                <textarea
                  id={id}
                  rows={7}
                  value={draft.instructions}
                  onChange={(event) => change("instructions", event.target.value)}
                />
              )}
            </Field>
          </fieldset>
          <div className="form-actions">
            <Button loading={busy} type="submit" disabled={busy || uploadingArtwork !== null}>
              Save definition
            </Button>
            <Button variant="quiet" onClick={onCancel}>
              Cancel
            </Button>
            <small>Saving never creates another version.</small>
          </div>
        </form>
      )}
      {localError && (
        <div className="editor-error" ref={errorSummary} tabIndex={-1} role="alert">
          <Notice variant="error">{localError}</Notice>
        </div>
      )}
    </div>
  );
}

type DetailsProps = {
  software: Software;
  version: SoftwareVersion;
  staging: string[];
  operations: Operation[];
  busy: boolean;
  onSelectVersion: (version: string) => void;
  onError: (reason: unknown) => void;
  onPerform: (action: () => Promise<unknown>, message: string) => Promise<Error | null>;
  onRemoved: () => void;
};

function SoftwareDetails({
  software,
  version,
  staging,
  operations,
  busy,
  onSelectVersion,
  onError,
  onPerform,
  onRemoved,
}: DetailsProps) {
  const definition = version.definition;
  const route = versionRoute(definition);
  const [editing, setEditing] = useState(false);
  const [stagingDirectory, setStagingDirectory] = useState("");
  const [newVersion, setNewVersion] = useState("");
  const [versionForm, setVersionForm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<"installation" | "version" | "software" | null>(
    null,
  );
  const currentOperations = operations.filter(
    (operation) =>
      operation.software_id === software.software_id &&
      operation.software_version === definition.software_version,
  );
  if (editing)
    return (
      <DefinitionEditor
        definition={definition}
        busy={busy}
        onError={onError}
        onCancel={() => setEditing(false)}
        onSave={async (value) => {
          const failure = await onPerform(async () => {
            await request(route, { method: "PUT", body: JSON.stringify(value) });
            setEditing(false);
          }, "Definition saved. The version is unchanged.");
          if (failure) throw failure;
        }}
      />
    );

  async function publish() {
    await onPerform(
      () =>
        request(`${route}/operations`, {
          method: "POST",
          body: JSON.stringify({ staging_directory: stagingDirectory }),
        }),
      "Publication started. Staging is moved after its paths have been checked.",
    );
  }

  return (
    <div className="software-details">
      <div className="detail-heading">
        <div>
          <div className="title-line">
            <h2>{definition.software_name}</h2>
            <span className="status-label">{stateLabels[version.status]}</span>
          </div>
          <p>
            {definition.software_platform} · {definition.execution_environment}
          </p>
        </div>
        <Button loading={busy} variant="secondary" disabled={busy} onClick={() => setEditing(true)}>
          Edit definition
        </Button>
      </div>
      <div className="version-bar">
        <Field label="Version">
          {(id) => (
            <select
              id={id}
              value={definition.software_version}
              onChange={(event) => {
                setDeleteTarget(null);
                onSelectVersion(event.target.value);
              }}
            >
              {software.versions.map((entry) => (
                <option
                  key={entry.definition.software_version}
                  value={entry.definition.software_version}
                >
                  {entry.definition.software_version}
                  {entry.definition.software_version === software.active_version ? " · active" : ""}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Button
          loading={busy}
          variant="quiet"
          disabled={busy}
          onClick={() => setVersionForm(!versionForm)}
        >
          <Plus size={16} aria-hidden="true" />
          Create version
        </Button>
        <a className="text-link" href={`/api/v1${route}/yaml`} download>
          Export YAML
        </a>
      </div>
      {versionForm && (
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void onPerform(async () => {
              await request(`/software/${software.software_id}/versions`, {
                method: "POST",
                body: JSON.stringify({
                  source_version: definition.software_version,
                  software_version: newVersion,
                }),
              });
              onSelectVersion(newVersion);
              setVersionForm(false);
            }, "Version created with copied metadata and no installation.");
          }}
        >
          <Field label="New version name" help="Copies this definition. Game files are not copied.">
            {(id) => (
              <Input
                id={id}
                value={newVersion}
                onChange={(event) => setNewVersion(event.target.value)}
                required
                pattern="[a-zA-Z0-9][a-zA-Z0-9._-]*"
              />
            )}
          </Field>
          <Button loading={busy} type="submit" disabled={busy}>
            Create version
          </Button>
        </form>
      )}
      <div className="software-summary">
        {(definition.cover_image || definition.alternate_image) && (
          <div className="software-artwork">
            {definition.cover_image && (
              <img
                className="cover-image"
                src={definition.cover_image}
                alt={`${definition.software_name} cover`}
              />
            )}
            {definition.alternate_image && (
              <img
                className="alternate-image"
                src={definition.alternate_image}
                alt={`${definition.software_name} alternate artwork`}
              />
            )}
          </div>
        )}
        <div>
          <p className="description">
            {definition.description || "Add a description in the definition editor."}
          </p>
          <dl className="facts">
            <div>
              <dt>Runtime image</dt>
              <dd>
                <code>{definition.container_image}</code>
              </dd>
            </div>
            <div>
              <dt>Launch defaults</dt>
              <dd>
                {definition.launch_profile.width_px} × {definition.launch_profile.height_px} ·{" "}
                {definition.launch_profile.frames_per_second} fps
                {definition.launch_profile.quality_preset &&
                  ` · ${definition.launch_profile.quality_preset}`}
              </dd>
            </div>
            <div>
              <dt>Estimated resources</dt>
              <dd>
                {definition.resource_estimates.cpu_cores} CPU cores ·{" "}
                {definition.resource_estimates.memory_gib} GiB memory ·{" "}
                {definition.resource_estimates.graphics_memory_gib} GiB graphics memory
              </dd>
            </div>
            {definition.mounts.map((mount) => (
              <div key={mount.purpose}>
                <dt>
                  {mount.purpose === "software" ? "Software · read-only" : "Player data · writable"}
                </dt>
                <dd>
                  <code>{mount.container_path}</code>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <section className="installation-section">
        <h3>Installation</h3>
        <p>
          Choose a prepared directory on the repository server. Publishing checks its paths and
          moves it out of staging. Test the prepared installation before publishing; this does not
          check game completeness.
        </p>
        <div className="installation-controls">
          <Field label="Server staging directory">
            {(id) => (
              <select
                id={id}
                value={stagingDirectory}
                onChange={(event) => setStagingDirectory(event.target.value)}
              >
                <option value="">Choose a directory</option>
                {staging.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Button
            loading={busy}
            disabled={busy || !stagingDirectory || version.published}
            onClick={() => {
              void publish();
            }}
          >
            Publish installation
          </Button>
        </div>
        {staging.length === 0 && (
          <p className="muted">
            No staged installations. Use the staging helper from the module guide to transfer your
            prepared files.
          </p>
        )}
        <div className="activation-row">
          <span>
            {software.active_version === definition.software_version
              ? "This is the active version."
              : "Only the active, published version appears in the catalog."}
          </span>
          <Button
            variant="secondary"
            disabled={
              busy ||
              version.status !== "published" ||
              software.active_version === definition.software_version
            }
            onClick={() => {
              void onPerform(
                () => request(`${route}/activate`, { method: "POST" }),
                "Active version changed. Ensure previous sessions were stopped before switching installations.",
              );
            }}
          >
            Make active
          </Button>
        </div>
      </section>
      {currentOperations.length > 0 && (
        <section className="operation-section">
          <h3>Recent operations</h3>
          <OperationList operations={currentOperations.slice(0, 5)} />
        </section>
      )}
      <section className="instructions-section">
        <h3>Build & preparation</h3>
        <p>Build runtime images in your terminal. Supply installed game files separately.</p>
        <pre>
          {definition.instructions ||
            "Add build and preparation instructions in the definition editor."}
        </pre>
      </section>
      <section className="removal-section">
        <h3>Remove resources</h3>
        <p>
          Stop sessions using these files before removing them. Repository removal never deletes
          player data.
        </p>
        <div className="button-row">
          {version.published && (
            <Button
              loading={busy}
              variant="quiet"
              disabled={busy}
              onClick={() => setDeleteTarget("installation")}
            >
              Remove installation
            </Button>
          )}
          <Button
            loading={busy}
            variant="quiet"
            disabled={busy}
            onClick={() => setDeleteTarget("version")}
          >
            Delete version
          </Button>
          <Button
            loading={busy}
            variant="danger"
            disabled={busy}
            onClick={() => setDeleteTarget("software")}
          >
            Delete software
          </Button>
        </div>
        {deleteTarget && (
          <Notice variant="warning">
            <p>
              Remove {deleteTarget} for <strong>{definition.software_name}</strong>? Active usage is
              not checked.{" "}
              {deleteTarget === "software" &&
                "All named versions and their installations will be removed."}
            </p>
            <div className="button-row">
              <Button
                loading={busy}
                variant="danger"
                disabled={busy}
                onClick={() => {
                  let targetRoute = route;
                  if (deleteTarget === "software")
                    targetRoute = `/software/${software.software_id}`;
                  if (deleteTarget === "installation") targetRoute = `${route}/installation`;
                  void onPerform(async () => {
                    await request(targetRoute, { method: "DELETE" });
                    if (deleteTarget !== "installation") onRemoved();
                    setDeleteTarget(null);
                  }, "Resource removed. Player data was retained.");
                }}
              >
                Confirm removal
              </Button>
              <Button variant="quiet" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
            </div>
          </Notice>
        )}
      </section>
    </div>
  );
}

function OperationList({ operations }: { operations: Operation[] }) {
  return (
    <div className="operation-list">
      {operations.map((operation) => (
        <article key={operation.operation_id} className="operation">
          <div>
            <strong>
              Operation · {operation.software_id} / {operation.software_version}
            </strong>
            <span
              className="status-label"
              role={operation.status === "running" ? "status" : undefined}
            >
              {operation.status}
            </span>
          </div>
          <p>
            {operation.entries_checked.toLocaleString()} entries checked ·{" "}
            {new Date(operation.started_at).toLocaleString()}
          </p>
          {operation.status === "running" && <progress aria-label="Operation progress" />}
          {operation.error && (
            <Notice variant={operation.status === "failed" ? "error" : "warning"}>
              {operation.error}
            </Notice>
          )}
        </article>
      ))}
    </div>
  );
}

function StorageView({
  storage,
  staging,
  operations,
  onRefresh,
}: {
  storage: Storage | null;
  staging: string[];
  operations: Operation[];
  onRefresh: () => void;
}) {
  return (
    <main className="storage-page">
      <div className="detail-heading">
        <div>
          <h1>Storage & operations</h1>
          <p>Published software is shared read-only across your local network.</p>
        </div>
        <Button variant="secondary" onClick={onRefresh}>
          Refresh
        </Button>
      </div>
      {storage && (
        <section>
          <h2>Repository storage</h2>
          <p>
            {formatBytes(storage.available_bytes)} available of {formatBytes(storage.total_bytes)}
          </p>
          <meter
            min={0}
            max={storage.total_bytes}
            value={storage.total_bytes - storage.available_bytes}
            aria-label="Repository storage used"
          />
          <dl className="facts">
            <div>
              <dt>NFS server</dt>
              <dd>
                {storage.software_share.server}:{storage.software_share.port}
              </dd>
            </div>
            <div>
              <dt>Published export</dt>
              <dd>
                {storage.software_share.export_path} · {storage.software_share.access}
              </dd>
            </div>
            <div>
              <dt>Allowed network</dt>
              <dd>{storage.software_share.allowed_subnet}</dd>
            </div>
          </dl>
          <p className="muted">
            Share configuration is managed in Compose. Player storage is managed separately by
            node-plexus.
          </p>
        </section>
      )}
      <section>
        <h2>Staged installations</h2>
        <p>Prepared directories on the server that you can publish.</p>
        {staging.length ? (
          <ul className="staging-list">
            {staging.map((name) => (
              <li key={name}>
                <Box size={18} aria-hidden="true" />
                {name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-message">No installations staged yet.</p>
        )}
      </section>
      <section>
        <h2>Operations</h2>
        {operations.length ? (
          <OperationList operations={operations} />
        ) : (
          <p className="empty-message">Publication results will appear here.</p>
        )}
      </section>
    </main>
  );
}
