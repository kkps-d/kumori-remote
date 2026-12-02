const contextTabs = [...document.querySelectorAll('[role="tab"]')];

function selectContextTab(selectedTab) {
  for (const tab of contextTabs) {
    const isSelected = tab === selectedTab;
    tab.setAttribute("aria-selected", String(isSelected));
    tab.tabIndex = isSelected ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden =
      !isSelected;
  }
}

for (const tab of contextTabs) {
  tab.addEventListener("click", () => selectContextTab(tab));
  tab.addEventListener("keydown", (event) => {
    const currentIndex = contextTabs.indexOf(tab);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight")
      nextIndex = (currentIndex + 1) % contextTabs.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (currentIndex - 1 + contextTabs.length) % contextTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = contextTabs.length - 1;
    else return;
    event.preventDefault();
    selectContextTab(contextTabs[nextIndex]);
    contextTabs[nextIndex].focus();
  });
}

const navigationLinks = [...document.querySelectorAll(".nav-link")];
const referenceSections = [...document.querySelectorAll("main > section")];

function updateCurrentSection() {
  let currentSection = referenceSections[0];
  for (const section of referenceSections) {
    if (section.getBoundingClientRect().top <= 120) currentSection = section;
  }
  for (const link of navigationLinks) {
    if (link.hash === `#${currentSection.id}`)
      link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

window.addEventListener("scroll", updateCurrentSection, { passive: true });
updateCurrentSection();

const connectButton = document.getElementById("connect-button");
const connectionResult = document.getElementById("connection-result");
let connectionTimer;
let previewConnected = false;

connectButton.addEventListener("click", () => {
  if (previewConnected) {
    previewConnected = false;
    connectionResult.hidden = true;
    connectButton.textContent = "Connect";
    return;
  }
  connectButton.disabled = true;
  connectButton.setAttribute("aria-busy", "true");
  connectButton.textContent = "Connecting…";
  connectionTimer = window.setTimeout(() => {
    previewConnected = true;
    connectButton.disabled = false;
    connectButton.removeAttribute("aria-busy");
    connectButton.textContent = "Disconnect";
    connectionResult.hidden = false;
    connectionResult.classList.add("connection-reveal");
  }, 900);
});

const soundButton = document.getElementById("sound-button");
const sessionButton = document.getElementById("session-button");
const clientStatus = document.getElementById("client-status");
let sessionEnded = false;

soundButton.addEventListener("click", () => {
  const isMuted = soundButton.getAttribute("aria-pressed") !== "true";
  soundButton.setAttribute("aria-pressed", String(isMuted));
  soundButton.querySelector("span").textContent = isMuted
    ? "Unmute audio"
    : "Mute audio";
  soundButton
    .querySelector("use")
    .setAttribute("href", isMuted ? "#muted" : "#sound");
  clientStatus.textContent = isMuted
    ? "Audio muted · Illustrative session"
    : "Audio on · Illustrative session";
});

sessionButton.addEventListener("click", () => {
  sessionEnded = !sessionEnded;
  soundButton.disabled = sessionEnded;
  sessionButton.textContent = sessionEnded ? "Restart preview" : "End preview";
  if (sessionEnded)
    clientStatus.textContent =
      "Preview ended. No live session was disconnected.";
  else {
    soundButton.setAttribute("aria-pressed", "false");
    soundButton.querySelector("span").textContent = "Mute audio";
    soundButton.querySelector("use").setAttribute("href", "#sound");
    clientStatus.textContent = "Audio on · Illustrative session";
  }
});

const actionStatus = document.getElementById("action-status");
const actionButton = document.getElementById("action-button");
let actionTimer;

actionButton.addEventListener("click", () => {
  actionStatus.classList.remove("k-field-error");
  actionButton.disabled = true;
  actionButton.setAttribute("aria-busy", "true");
  actionButton.textContent = "Working…";
  actionStatus.textContent = "An action is in progress. Please wait.";
  actionTimer = window.setTimeout(() => {
    actionButton.disabled = false;
    actionButton.removeAttribute("aria-busy");
    actionButton.textContent = "Try again";
    actionStatus.textContent =
      "Done. The preview action completed successfully.";
  }, 900);
});

document.getElementById("error-button").addEventListener("click", () => {
  actionStatus.textContent =
    "Example error: couldn’t reach this computer. Check that it’s online, then try again.";
  actionStatus.classList.add("k-field-error");
});

const preferencesForm = document.getElementById("preferences-form");
const displayNameInput = document.getElementById("display-name");
const nameError = document.getElementById("name-error");
const formMessage = document.getElementById("form-message");

preferencesForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const displayName = displayNameInput.value.trim();
  const hasName = displayName.length > 0;
  displayNameInput.setAttribute("aria-invalid", String(!hasName));
  nameError.hidden = hasName;
  formMessage.textContent = "";
  if (!hasName) {
    displayNameInput.focus();
    return;
  }
  const preference = document.getElementById("stream-quality").value;
  const remembersPreference = preferencesForm.elements.remember.checked;
  if (remembersPreference)
    formMessage.textContent = `Saved for this preview, ${displayName}. ${preference}.`;
  else formMessage.textContent = `Applied once, ${displayName}. ${preference}.`;
});

displayNameInput.addEventListener("input", () => {
  if (displayNameInput.value.trim()) {
    displayNameInput.removeAttribute("aria-invalid");
    nameError.hidden = true;
  }
  formMessage.textContent = "";
});

document.getElementById("stream-quality").addEventListener("change", () => {
  formMessage.textContent = "";
});
preferencesForm.elements.remember.addEventListener("change", () => {
  formMessage.textContent = "";
});

document.getElementById("reset-button").addEventListener("click", () => {
  window.clearTimeout(actionTimer);
  window.clearTimeout(connectionTimer);
  actionButton.disabled = false;
  actionButton.removeAttribute("aria-busy");
  actionButton.textContent = "Try an action";
  actionStatus.classList.remove("k-field-error");
  actionStatus.textContent = "One primary action per task. Gray supports it.";
  previewConnected = false;
  connectButton.disabled = false;
  connectButton.removeAttribute("aria-busy");
  connectButton.textContent = "Connect";
  connectionResult.hidden = true;
  connectionResult.classList.remove("connection-reveal");
  preferencesForm.reset();
  displayNameInput.removeAttribute("aria-invalid");
  nameError.hidden = true;
  formMessage.textContent = "";
});
