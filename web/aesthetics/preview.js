const resources = [
  {
    id: "studio",
    name: "Studio desktop",
    kind: "Computer",
    system: "Ubuntu",
    detail: "Physical computer",
    ready: true,
    icon: "monitor",
  },
  {
    id: "windows",
    name: "Windows workstation",
    kind: "Computer",
    system: "Windows 11",
    detail: "Physical computer",
    ready: true,
    icon: "monitor",
  },
  {
    id: "games",
    name: "Game workspace",
    kind: "Game",
    system: "Container",
    detail: "Host unavailable",
    ready: false,
    icon: "game",
  },
];

const root = document.documentElement;
const panel = document.getElementById("context-panel");
const parameters = new URLSearchParams(location.search);
const contexts = ["desk", "stream", "landing", "foundations"];
let activeContext = contexts.includes(parameters.get("context"))
  ? parameters.get("context")
  : "desk";
let selectedResourceId = "studio";
let searchQuery = "";
let resourceKind = "all";
let connectionState = "idle";
let connectionTimer;
let audioMuted = false;
let settingsOpen = false;
let quality = "Balanced";

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function icon(name, extraClass = "") {
  return `<svg class="k-icon ${extraClass}" aria-hidden="true"><use href="#${name}"></use></svg>`;
}

function selectedResource() {
  return resources.find((resource) => resource.id === selectedResourceId);
}

function filteredResources() {
  return resources.filter((resource) => {
    const matchesKind = resourceKind === "all" || resource.kind === resourceKind;
    const matchesSearch = `${resource.name} ${resource.system}`
      .toLowerCase()
      .includes(searchQuery.toLowerCase());
    return matchesKind && matchesSearch;
  });
}

function badge(resource) {
  if (!resource.ready) return `<span class="k-badge">Offline</span>`;
  return `<span class="k-badge k-badge--success">${icon("check")}Ready</span>`;
}

function connectButton(label = "Connect") {
  const resource = selectedResource();
  if (!resource.ready)
    return `<button class="k-button" id="connect-button" disabled>Unavailable</button>`;
  let buttonLabel = label;
  if (connectionState === "connecting") buttonLabel = "Connecting…";
  if (connectionState === "connected") buttonLabel = "End preview";
  if (connectionState === "error") buttonLabel = "Retry connection";
  return `<button class="k-button" id="connect-button" data-action="connect" aria-busy="${connectionState === "connecting"}" aria-disabled="${connectionState === "connecting"}">${buttonLabel}${icon("arrow")}</button>`;
}

function feedback() {
  if (connectionState === "error")
    return `<div class="k-notice k-notice--error app-feedback">${icon("error")}<p><strong>Couldn’t reach this computer.</strong><br>Check that it’s online, then retry. This interruption is simulated.</p></div>`;
  if (connectionState === "connected")
    return `<div class="k-notice app-feedback">${icon("check")}<p><strong>Preview connected.</strong><br>No live connection was made. Your actual stream would open here.</p></div>`;
  if (!selectedResource().ready)
    return `<div class="k-notice k-notice--warning app-feedback">${icon("warning")}<p><strong>This host is unavailable.</strong><br>Choose another computer or check that this host is online.</p></div>`;
  return "";
}

function brand(appearance = "auto") {
  return `<span class="app-brand" data-appearance="${appearance}"><span class="app-brand-mark" aria-hidden="true"></span>kumori</span>`;
}

function appBar(label = "Your space") {
  return `<div class="app-bar">${brand()}<span class="app-bar-label">${label}</span><span class="app-person">Personal workspace</span></div>`;
}

function collectionTools() {
  return `<div class="collection-tools"><label class="search-field">${icon("search")}<span class="k-sr-only">Find a resource</span><input class="k-input" type="search" id="resource-search" value="${escapeHtml(searchQuery)}" placeholder="Find a resource" autocomplete="off"></label><div class="kind-filter"><label class="k-sr-only" for="resource-kind">Resource type</label><select class="k-select" id="resource-kind"><option value="all"${resourceKind === "all" ? " selected" : ""}>All resources</option><option value="Computer"${resourceKind === "Computer" ? " selected" : ""}>Computers</option><option value="Game"${resourceKind === "Game" ? " selected" : ""}>Games</option></select></div></div>`;
}

function emptyState() {
  return `<div class="empty-result">${icon("search")}<h3>No matching resources.</h3><p>Try a different name or include all resource types.</p><button class="k-button k-button--secondary" data-action="clear-filters">Clear filters</button></div>`;
}

function resourceChoices() {
  const matches = filteredResources();
  if (!matches.length) return emptyState();
  return `<ul class="resource-choices">${matches.map((resource) => `<li><button class="resource-choice" id="choice-${resource.id}" data-resource="${resource.id}" aria-pressed="${selectedResourceId === resource.id}"><span class="resource-symbol">${icon(resource.icon)}</span><span class="resource-copy"><strong>${resource.name}</strong><span>${resource.system} · ${resource.detail}</span></span>${badge(resource)}</button></li>`).join("")}</ul>`;
}

function resourceFacts() {
  const resource = selectedResource();
  return `<dl class="resource-facts"><div><dt>Platform</dt><dd>${resource.system}</dd></div><div><dt>Source</dt><dd>${resource.detail}</dd></div><div><dt>Access</dt><dd>Personal</dd></div></dl>`;
}

function route() {
  const connected = connectionState === "connected";
  return `<div class="connection-route" data-state="${connectionState}" aria-label="Connection from selected computer to this browser"><div class="route-node">${icon("monitor")}<strong>${selectedResource().name}</strong><span>Source</span></div><svg class="route-line" viewBox="0 0 140 40" role="img" aria-label="${connected ? "Preview connected" : "Connection preview"}"><path d="M8 20h124"></path><circle cx="8" cy="20" r="4"></circle><circle cx="132" cy="20" r="4"></circle></svg><div class="route-node">${icon("browser")}<strong>This browser</strong><span>Destination</span></div></div>`;
}

function renderWorkspace() {
  const resource = selectedResource();
  return `${appBar()}<div class="app-content"><header class="app-heading"><h2>Your space, within reach.</h2><p>Your computers, apps, and games. Ready when you are.</p></header><div class="desk-layout"><section class="selected-resource" aria-labelledby="selected-title"><div class="large-resource-symbol">${icon(resource.icon)}</div><div class="selected-title-row">${badge(resource)}<h3 id="selected-title">${resource.name}</h3></div><p class="selected-description">A familiar workspace, one connection away.</p>${resourceFacts()}<div class="selected-actions">${connectButton()}<span>Illustrative session</span></div>${feedback()}</section><section class="resource-collection" aria-label="Your library"><h3>Your library</h3>${collectionTools()}${resourceChoices()}</section></div></div>`;
}

function renderDesk() {
  return `<div class="app-demo desk-demo">${renderWorkspace()}</div>`;
}

function renderStream() {
  return `<div class="app-demo stream-demo">${appBar("Streaming client")}<div class="stream-layout"><section class="stream-view" aria-label="Video area"><div class="stream-placeholder">${icon("monitor")}<h2>${selectedResource().name}</h2><p>Stream preview · Illustrative content</p><span class="k-badge${connectionState === "connected" ? " k-badge--success" : ""}">${connectionState === "connected" ? "Preview connected" : "No live stream"}</span></div><div class="stream-toolbar">${connectButton("Start preview")}<button class="k-button k-button--secondary" id="audio-button" data-action="mute" aria-pressed="${audioMuted}">${icon("sound")}${audioMuted ? "Unmute audio" : "Mute audio"}</button><button class="k-button k-button--secondary" id="settings-button" data-action="settings" aria-expanded="${settingsOpen}" aria-controls="stream-settings">${icon("settings")}Settings</button></div></section><aside class="stream-aside"><h3>A direct line to your space.</h3><p>The video owns the viewport. Connection information and recovery stay close.</p>${route()}<div class="stream-settings" id="stream-settings"${settingsOpen ? "" : " hidden"}><label class="k-label" for="stream-quality">Streaming quality</label><select class="k-select" id="stream-quality">${["Balanced", "Lower bandwidth", "Image quality"].map((option) => `<option${quality === option ? " selected" : ""}>${option}</option>`).join("")}</select></div>${feedback()}<button class="text-action" data-action="interrupt">Simulate an interruption</button></aside></div></div>`;
}

function renderLanding() {
  return `<div class="app-demo landing-demo">${appBar("Landing type study")}<div class="landing-layout"><section><h2 class="landing-title">Your cloud.<br>Your way.</h2><p>Stream your apps, games, and computers to a browser. Self-hosted, and right at home.</p><div class="landing-actions"><button class="k-button" data-open-context="desk">Explore your space${icon("arrow")}</button><button class="text-action" data-open-context="foundations">See the foundations</button></div></section><aside class="landing-product"><div class="large-resource-symbol">${icon("cloud")}</div><h3>Apps.<br>Games.<br>Desktops.</h3><p>One familiar design language, from the first page to the streaming session.</p><span class="k-badge">Composition &amp; type study</span></aside></div></div>`;
}

function renderFoundations() {
  const colors = getComputedStyle(root);
  const swatches = [
    ["Primary", "primary", "on-primary"],
    ["Secondary", "secondary", "on-secondary"],
    ["Warning", "warning-soft", "on-warning"],
    ["Error", "error-soft", "on-error"],
  ];
  return `<div class="app-demo foundation-demo"><div class="app-content"><header class="app-heading"><h2>Clear at every scale.</h2><p>The same decisions, from typography to the smallest state.</p></header><section aria-label="Logo variants" class="foundation-brand-grid"><div class="brand-sample-light">${brand("light")}<p>Light</p></div><div class="brand-sample-dark">${brand("dark")}<p>Dark</p></div><div class="brand-sample-overlay">${brand("overlay")}<p>Artwork overlay</p></div></section><div class="foundation-colors">${swatches.map(([name, background, foreground]) => `<div style="background:var(--color-${background});color:var(--color-${foreground})"><strong>${name}</strong><code>${colors.getPropertyValue(`--color-${background}`).trim().toUpperCase()}</code></div>`).join("")}</div><div class="foundation-grid"><section><h3 class="foundation-type">Aa. A little character.</h3><p>Rounded headings carry the identity. Manrope keeps controls, reading, and data composed.</p><div class="type-characters">Aa Bb Cc · 0123456789</div><div class="sample-actions">${connectButton("Try an action")}<button class="k-button k-button--secondary" disabled>Unavailable</button></div>${feedback()}<div class="k-notice k-notice--warning">${icon("warning")}<p><strong>Connection is unstable.</strong><br>Try a lower quality if the picture stutters.</p></div></section><form id="sample-form" novalidate><h3>Fields that explain themselves.</h3><div class="k-field"><label class="k-label" for="computer-name">Computer name</label><input class="k-input" id="computer-name" maxlength="48" placeholder="e.g. Studio desktop" aria-describedby="computer-help computer-error"><p class="k-help" id="computer-help">Demo only. Your name is not stored.</p><p class="k-field-error" id="computer-error" hidden>Enter a name so you can identify this computer.</p></div><label class="k-checkbox"><input type="checkbox" checked>Show this computer in my library</label><button class="k-button" type="submit">Save name</button><p class="form-feedback" id="form-feedback" role="status"></p><div class="k-notice k-notice--error">${icon("error")}<p><strong>Couldn’t reach this computer.</strong><br>Check that it’s online, then retry.</p></div></form></div></div></div>`;
}

function announce(message) {
  document.getElementById("reference-status").textContent = message;
}

function renderPanel() {
  const focusedElement = document.activeElement;
  const focusedId = panel.contains(focusedElement) ? focusedElement.id : "";
  const selectionStart = focusedElement.selectionStart;
  const selectionEnd = focusedElement.selectionEnd;
  const templates = {
    desk: renderDesk,
    stream: renderStream,
    landing: renderLanding,
    foundations: renderFoundations,
  };
  panel.innerHTML = templates[activeContext]();
  panel.setAttribute("aria-labelledby", `tab-${activeContext}`);
  for (const tab of document.querySelectorAll("[data-context]")) {
    const isSelected = tab.dataset.context === activeContext;
    tab.setAttribute("aria-selected", String(isSelected));
    tab.tabIndex = isSelected ? 0 : -1;
  }
  const replacement = focusedId ? document.getElementById(focusedId) : null;
  if (replacement) {
    replacement.focus({ preventScroll: true });
    if (typeof selectionStart === "number" && ["text", "search"].includes(replacement.type))
      replacement.setSelectionRange(selectionStart, selectionEnd);
  }
}

function updateAddress() {
  const url = new URL(location.href);
  url.searchParams.delete("variant");
  url.searchParams.set("theme", root.dataset.theme);
  url.searchParams.set("context", activeContext);
  try {
    history.replaceState(null, "", url);
  } catch {
    /* Local-file hosts may restrict history updates. */
  }
}

function updateTheme() {
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root)
    .getPropertyValue("--color-canvas")
    .trim();
  document
    .getElementById("theme-toggle")
    .setAttribute("aria-pressed", String(root.dataset.theme === "dark"));
  updateAddress();
  renderPanel();
}

function selectContext(context, focusTab = false) {
  activeContext = context;
  updateAddress();
  renderPanel();
  if (focusTab) document.getElementById(`tab-${context}`).focus();
}

function beginConnection() {
  if (!selectedResource().ready || connectionState === "connecting") return;
  if (connectionState === "connected") {
    connectionState = "idle";
    announce("Preview ended. No live session was disconnected.");
    renderPanel();
    return;
  }
  connectionState = "connecting";
  announce("Connecting to the example computer.");
  renderPanel();
  connectionTimer = setTimeout(() => {
    connectionState = "connected";
    announce("Preview connected. No live connection was made.");
    renderPanel();
  }, 850);
}

document.getElementById("theme-toggle").addEventListener("click", () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try {
    localStorage.setItem("kumori-theme", root.dataset.theme);
  } catch {
    /* Theme selection still works without storage. */
  }
  updateTheme();
  announce(`${root.dataset.theme} theme selected.`);
});

const contextTabs = [...document.querySelectorAll("[data-context]")];
contextTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectContext(tab.dataset.context));
  tab.addEventListener("keydown", (event) => {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % contextTabs.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + contextTabs.length) % contextTabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = contextTabs.length - 1;
    else return;
    event.preventDefault();
    selectContext(contextTabs[next].dataset.context, true);
  });
});

panel.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || button.disabled) return;
  if (button.dataset.resource) {
    clearTimeout(connectionTimer);
    selectedResourceId = button.dataset.resource;
    connectionState = "idle";
    renderPanel();
    announce(`${selectedResource().name} selected.`);
    return;
  }
  if (button.dataset.openContext) {
    selectContext(button.dataset.openContext, true);
    return;
  }
  const action = button.dataset.action;
  if (action === "connect") beginConnection();
  if (action === "clear-filters") {
    searchQuery = "";
    resourceKind = "all";
    renderPanel();
    document.getElementById("resource-search").focus();
  }
  if (action === "mute") {
    audioMuted = !audioMuted;
    renderPanel();
    announce(audioMuted ? "Audio muted." : "Audio unmuted.");
  }
  if (action === "settings") {
    settingsOpen = !settingsOpen;
    renderPanel();
  }
  if (action === "interrupt") {
    clearTimeout(connectionTimer);
    connectionState = "error";
    renderPanel();
    announce("Simulated interruption. Check the computer and retry the connection.");
  }
});

panel.addEventListener("input", (event) => {
  if (event.target.id === "resource-search") {
    searchQuery = event.target.value;
    renderPanel();
  }
  if (event.target.id === "computer-name") {
    event.target.removeAttribute("aria-invalid");
    document.getElementById("computer-error").hidden = true;
    document.getElementById("form-feedback").textContent = "";
  }
});

panel.addEventListener("change", (event) => {
  if (event.target.id === "resource-kind") {
    resourceKind = event.target.value;
    renderPanel();
  }
  if (event.target.id === "stream-quality") {
    quality = event.target.value;
    announce(`${quality} selected for the preview.`);
  }
});

panel.addEventListener("submit", (event) => {
  if (event.target.id !== "sample-form") return;
  event.preventDefault();
  const input = document.getElementById("computer-name");
  const isValid = input.value.trim().length > 0;
  input.setAttribute("aria-invalid", String(!isValid));
  document.getElementById("computer-error").hidden = isValid;
  if (!isValid) {
    input.focus();
    return;
  }
  document.getElementById("form-feedback").textContent =
    `${input.value.trim()} saved for this example. Nothing was stored.`;
});

updateTheme();
