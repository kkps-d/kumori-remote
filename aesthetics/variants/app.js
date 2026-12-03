const directions = {
  cirrus: {
    name: "Cirrus",
    description:
      "An open, confident workspace. Generous type gives the important things room to stand on their own.",
    specification: "Fredoka 500 · 48px controls · Open planes",
    title: "Your space, within reach.",
    rules: [
      [
        "Presence",
        "One generous heading leads. Supporting content stays quiet and aligned.",
      ],
      [
        "Open planes",
        "Separate the selected computer from the library through space, not stacked cards.",
      ],
      [
        "Measured softness",
        "Full rounded terminals meet modest 12px control corners.",
      ],
    ],
  },
  stratus: {
    name: "Stratus",
    description:
      "A precise resource console. Consistent rows, clear edges, and compact rhythm put the work first.",
    specification: "Nunito 780 · 44px controls · Aligned rows",
    title: "Resource library",
    rules: [
      [
        "Rhythm",
        "Names, status, and actions share columns, making changes easy to scan.",
      ],
      [
        "Useful density",
        "Compact spacing preserves 44px actions and readable labels.",
      ],
      [
        "Exact edges",
        "Six-pixel control corners and quiet dividers keep the soft type composed.",
      ],
    ],
  },
  nimbus: {
    name: "Nimbus",
    description:
      "A composed session space. Tonal layers establish focus; a floating action dock keeps the next step close.",
    specification: "Baloo 2 650 · 48px controls · Tonal layers",
    title: "Stay in your flow.",
    rules: [
      [
        "Tonal depth",
        "Use distinct gray planes to separate the library, preview, and actions.",
      ],
      [
        "Anchored actions",
        "The session dock belongs to the selected computer and floats only over its preview.",
      ],
      [
        "Soft emphasis",
        "Baloo 2 appears at major headings; Manrope keeps operation precise.",
      ],
    ],
  },
  current: {
    name: "Current",
    description:
      "A clear route from computer to browser. The split workspace keeps the source, connection, and controls together.",
    specification: "Comfortaa 650 · 48px controls · Connected panes",
    title: "Make the connection.",
    rules: [
      [
        "Source and destination",
        "Make the selected computer and receiving browser explicit.",
      ],
      [
        "Two working panes",
        "The library stays visible while connection details change.",
      ],
      [
        "Purposeful motion",
        "Only the connecting route moves. Reduced motion keeps it still.",
      ],
    ],
  },
  cumulus: {
    name: "Cumulus",
    description:
      "The most expressive cloud voice. Sculptural headings sit above a disciplined, centered resource library.",
    specification: "DynaPuff 500 · 48px controls · Central library",
    title: "All your spaces.\nOne little cloud.",
    rules: [
      [
        "One expressive voice",
        "Use the puffy face for major headings, with clean sans serif controls underneath.",
      ],
      [
        "A clear center",
        "A narrow library and generous margins keep the large type grounded.",
      ],
      [
        "Soft controls",
        "Pill-shaped actions add character; work areas retain restrained corners.",
      ],
    ],
  },
};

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
    const matchesKind =
      resourceKind === "all" || resource.kind === resourceKind;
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

function brand() {
  return `<span class="app-brand">${icon("cloud")}kumori</span>`;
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

function renderCirrus() {
  const resource = selectedResource();
  return `${appBar()}<div class="app-content"><header class="app-heading"><h2>${directions.cirrus.title}</h2><p>Your computers, apps, and games. Ready when you are.</p></header><div class="desk-layout"><section class="selected-resource" aria-labelledby="selected-title"><div class="large-resource-symbol">${icon(resource.icon)}</div><div class="selected-title-row">${badge(resource)}<h3 id="selected-title">${resource.name}</h3></div><p class="selected-description">A familiar workspace, one connection away.</p>${resourceFacts()}<div class="selected-actions">${connectButton()}<span>Illustrative session</span></div>${feedback()}</section><section class="resource-collection" aria-label="Your library"><h3>Your library</h3>${collectionTools()}${resourceChoices()}</section></div></div>`;
}

function resourceTable() {
  const matches = filteredResources();
  if (!matches.length) return emptyState();
  return `<table class="resource-table"><caption class="k-sr-only">Example resource library</caption><thead><tr><th scope="col">Resource</th><th scope="col" class="type-column">Type</th><th scope="col">Status</th><th scope="col"><span class="k-sr-only">Selection</span></th></tr></thead><tbody>${matches.map((resource) => `<tr data-selected="${resource.id === selectedResourceId}"><th scope="row"><span class="table-name">${icon(resource.icon)}${resource.name}</span><span class="table-system">${resource.system}</span></th><td class="type-column">${resource.kind}</td><td>${badge(resource)}</td><td><button class="k-button k-button--secondary" id="choice-${resource.id}" data-resource="${resource.id}" aria-pressed="${resource.id === selectedResourceId}">${resource.id === selectedResourceId ? "Selected" : "Select"}</button></td></tr>`).join("")}</tbody></table>`;
}

function renderStratus() {
  return `${appBar("Library")}<div class="stratus-shell"><aside class="library-rail"><h3>Find your source</h3>${collectionTools()}<p>Resources shared with you appear here. Search by name or platform.</p><div class="rail-note">${icon("cloud")}Self-hosted streaming</div></aside><div class="app-content"><header class="app-heading"><h2>${directions.stratus.title}</h2><p>Select a source, then connect.</p></header>${resourceTable()}<section class="selected-strip" aria-label="Selected resource"><div><span class="selected-caption">Selected computer</span><h3>${selectedResource().name}</h3></div>${connectButton()}</section>${resourceFacts()}${feedback()}</div></div>`;
}

function renderNimbus() {
  return `${appBar()}<div class="app-content"><header class="app-heading"><h2>${directions.nimbus.title}</h2><p>A clear space for whatever you’re returning to.</p></header><div class="desk-layout"><section class="nimbus-focus" aria-label="Selected computer"><div class="selected-stage"><div class="stage-mark">${icon(selectedResource().icon)}</div><h3>${selectedResource().name}</h3><p>${selectedResource().system} · ${selectedResource().detail}</p>${badge(selectedResource())}</div><div class="session-dock"><span>${icon("monitor")}Your next session</span>${connectButton()}</div>${feedback()}</section><section class="resource-collection" aria-label="Your sources"><h3>Your sources</h3>${collectionTools()}${resourceChoices()}</section></div></div>`;
}

function renderCurrent() {
  return `${appBar("Connections")}<div class="current-shell"><aside class="resource-collection"><h3>Choose a source</h3>${collectionTools()}${resourceChoices()}</aside><section class="app-content"><header class="app-heading"><h2>${directions.current.title}</h2><p>Your selected computer, streamed to this browser.</p></header>${route()}<div class="connection-summary"><h3>${selectedResource().name}</h3>${badge(selectedResource())}</div>${resourceFacts()}<div class="selected-actions">${connectButton()}<span>WebRTC session preview</span></div>${feedback()}</section></div>`;
}

function renderCumulus() {
  return `${appBar()}<div class="app-content"><header class="app-heading"><h2>${directions.cumulus.title.replace("\n", "<br>")}</h2><p>Your computers and games, gathered in one place.</p></header><section class="central-library" aria-label="Resource library">${collectionTools()}${resourceChoices()}<div class="central-action"><div><span class="selected-caption">Your selection</span><strong>${selectedResource().name}</strong></div>${connectButton()}</div>${feedback()}</section></div>`;
}

function renderDesk() {
  const templates = {
    cirrus: renderCirrus,
    stratus: renderStratus,
    nimbus: renderNimbus,
    current: renderCurrent,
    cumulus: renderCumulus,
  };
  return `<div class="app-demo desk-demo">${templates[root.dataset.variant]()}</div>`;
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
  return `<div class="app-demo foundation-demo"><div class="app-content"><header class="app-heading"><h2>Clear at every scale.</h2><p>The same decisions, from typography to the smallest state.</p></header><div class="foundation-colors">${swatches.map(([name, background, foreground]) => `<div style="background:var(--color-${background});color:var(--color-${foreground})"><strong>${name}</strong><code>${colors.getPropertyValue(`--color-${background}`).trim().toUpperCase()}</code></div>`).join("")}</div><div class="foundation-grid"><section><h3 class="foundation-type">Aa. A little character.</h3><p>Rounded headings carry the identity. Manrope keeps controls, reading, and data composed.</p><div class="type-characters">Aa Bb Cc · 0123456789</div><div class="sample-actions">${connectButton("Try an action")}<button class="k-button k-button--secondary" disabled>Unavailable</button></div>${feedback()}<div class="k-notice k-notice--warning">${icon("warning")}<p><strong>Connection is unstable.</strong><br>Try a lower quality if the picture stutters.</p></div></section><form id="sample-form" novalidate><h3>Fields that explain themselves.</h3><div class="k-field"><label class="k-label" for="computer-name">Computer name</label><input class="k-input" id="computer-name" maxlength="48" placeholder="e.g. Studio desktop" aria-describedby="computer-help computer-error"><p class="k-help" id="computer-help">Demo only. Your name is not stored.</p><p class="k-field-error" id="computer-error" hidden>Enter a name so you can identify this computer.</p></div><label class="k-checkbox"><input type="checkbox" checked>Show this computer in my library</label><button class="k-button" type="submit">Save name</button><p class="form-feedback" id="form-feedback" role="status"></p><div class="k-notice k-notice--error">${icon("error")}<p><strong>Couldn’t reach this computer.</strong><br>Check that it’s online, then retry.</p></div></form></div></div></div>`;
}

function announce(message) {
  document.getElementById("comparison-status").textContent = message;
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
    if (
      typeof selectionStart === "number" &&
      ["text", "search"].includes(replacement.type)
    )
      replacement.setSelectionRange(selectionStart, selectionEnd);
  }
}

function updateAddress() {
  const url = new URL(location.href);
  url.searchParams.set("variant", root.dataset.variant);
  url.searchParams.set("theme", root.dataset.theme);
  url.searchParams.set("context", activeContext);
  try {
    history.replaceState(null, "", url);
  } catch {
    /* Local-file hosts may restrict history updates. */
  }
  for (const link of document.querySelectorAll("[data-direction]")) {
    const destination = new URL(location.href);
    destination.searchParams.set("variant", link.dataset.direction);
    link.href = destination.href;
  }
}

function keepDirectionVisible() {
  const directionNavigation = document.querySelector(".direction-nav");
  const currentDirectionLink = directionNavigation.querySelector(
    '[aria-current="page"]',
  );
  if (!currentDirectionLink) return;
  directionNavigation.scrollLeft +=
    currentDirectionLink.getBoundingClientRect().left -
    directionNavigation.getBoundingClientRect().left -
    (directionNavigation.clientWidth - currentDirectionLink.clientWidth) / 2;
}

function updateDirection() {
  const direction = directions[root.dataset.variant];
  document.getElementById("direction-title").textContent = direction.name;
  document.getElementById("direction-description").textContent =
    direction.description;
  document.getElementById("direction-spec").textContent =
    direction.specification;
  document.getElementById("design-link").href =
    `./${root.dataset.variant}/DESIGN.md`;
  document.getElementById("direction-rules").innerHTML = direction.rules
    .map(
      ([title, description]) =>
        `<div><dt>${title}</dt><dd>${description}</dd></div>`,
    )
    .join("");
  for (const link of document.querySelectorAll("[data-direction]")) {
    if (link.dataset.direction === root.dataset.variant)
      link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  keepDirectionVisible();
  document.title = `Kumori · ${direction.name} design direction`;
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(
    root,
  )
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

document.querySelectorAll("[data-direction]").forEach((link) =>
  link.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    root.dataset.variant = link.dataset.direction;
    updateDirection();
    announce(`${directions[root.dataset.variant].name} selected.`);
  }),
);

document.getElementById("theme-toggle").addEventListener("click", () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try {
    localStorage.setItem("kumori-variants-theme", root.dataset.theme);
  } catch {
    /* Theme selection still works without storage. */
  }
  updateDirection();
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
    announce(
      "Simulated interruption. Check the computer and retry the connection.",
    );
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

updateDirection();
document.fonts.ready.then(keepDirectionVisible);
window.addEventListener("resize", keepDirectionVisible);
if ("ResizeObserver" in window) {
  const directionObserver = new ResizeObserver(keepDirectionVisible);
  directionObserver.observe(document.querySelector(".direction-nav"));
  document
    .querySelectorAll("[data-direction]")
    .forEach((link) => directionObserver.observe(link));
}
