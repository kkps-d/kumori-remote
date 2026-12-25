const controls = [...document.querySelectorAll("[data-button], [data-stick], [data-trigger]")];
const connection = document.querySelector("#connection");
const connectButton = document.querySelector("#connect");
const settings = document.querySelector("#settings");
const settingsButton = document.querySelector("#settings-open");
const fullscreenButton = document.querySelector("#fullscreen");
const fullscreenStatus = document.querySelector("#fullscreen-status");
const resetButton = document.querySelector("#reset");
const profileSelect = document.querySelector("#profile");
const modeStatus = document.querySelector("#mode-status");
const gyroPanel = document.querySelector("#gyro");
const motionButton = document.querySelector("#phone-motion");
const gyroStatus = document.querySelector("#gyro-status");
const gyroSliders = [...gyroPanel.querySelectorAll("input")];
const gyroOutputs = [...gyroPanel.querySelectorAll("output")];
const gestures = new Map();
const touchInstructions = "Drag sticks and triggers. Press and hold buttons.";
const leaseMs = 1000;

function neutralState() {
  return {
    buttons: [],
    left_stick: [0, 0],
    right_stick: [0, 0],
    left_trigger: 0,
    right_trigger: 0,
  };
}

const neutral = JSON.stringify(neutralState());
let current = neutral;
let rendered = neutralState();
let connected = false;
let generation;
let changingDevice = false;
let inputSocket;
let mode = "touch";
let gamepadIndex;
let touchFrame;
let gamepadFrame;
let waitForNeutral = false;
let gyro = [0, 0, 0];
let phoneMotion = false;
let motionPending = false;
let lastMotion = 0;
let lastMotionPublished = 0;
let lastInputSent = 0;

const motionAvailable = window.isSecureContext && typeof window.DeviceMotionEvent === "function";
const manualGyroStatus = motionAvailable
  ? "Set a test rate with the sliders or use your phone’s motion sensor."
  : "Use the sliders for test rates. Phone motion needs a trusted HTTPS page.";

function setModeStatus(text) {
  if (modeStatus.textContent !== text) modeStatus.textContent = text;
}

function syncControls() {
  for (const control of controls)
    control.disabled = !connected || mode !== "touch" || settings.open;
  resetButton.disabled = !connected;
  profileSelect.disabled = generation === undefined || changingDevice;
  gyroPanel.hidden = !connected || profileSelect.value !== "dualsense";
  motionButton.disabled = gyroPanel.hidden || !motionAvailable || motionPending;
  for (const slider of gyroSliders)
    slider.disabled = gyroPanel.hidden || phoneMotion || motionPending;
}

function render(state) {
  const axes = state.gyroscope ?? [0, 0, 0];
  for (const [index, output] of gyroOutputs.entries()) {
    if (axes[index] === (rendered.gyroscope?.[index] ?? 0)) continue;
    output.value = `${axes[index]} °/s`;
    if (!phoneMotion) gyroSliders[index].valueAsNumber = axes[index];
  }
  for (const control of controls) {
    const { button, stick, trigger } = control.dataset;
    if (button) {
      const pressed = state.buttons.includes(button);
      if (pressed !== rendered.buttons.includes(button))
        control.toggleAttribute("data-active", pressed);
    } else if (stick) {
      const [x, y] = state[stick];
      const [previousX, previousY] = rendered[stick];
      if (x === previousX && y === previousY) continue;
      control.firstElementChild.style.transform = `translate(${x * 34}%, ${y * 34}%)`;
      control.toggleAttribute("data-active", x !== 0 || y !== 0);
    } else if (state[trigger] !== rendered[trigger]) {
      const percent = `${Math.round(state[trigger] * 100)}%`;
      control.style.setProperty("--pressure", state[trigger]);
      control.querySelector("[data-value]").textContent = percent;
    }
  }
  rendered = state;
}

function setConnectionStatus(text, { busy = false, error = false } = {}) {
  connection.textContent = text;
  connection.dataset.busy = busy ? "true" : "false";
  connection.toggleAttribute("data-error", error);
}

function failed(message) {
  connected = false;
  generation = undefined;
  const socket = inputSocket;
  inputSocket = undefined;
  socket?.close();
  stopMotion();
  clearTouchGestures();
  current = neutral;
  render(neutralState());
  syncControls();
  setConnectionStatus(message, { error: true });
  connectButton.hidden = false;
}

const profiles = { xbox360: "Xbox 360", dualsense: "DualSense", none: "No controller" };
const xboxLabels = {
  north: ["Y", "Y"],
  west: ["X", "X"],
  east: ["B", "B"],
  south: ["A", "A"],
  left_bumper: ["LB", "Left bumper"],
  right_bumper: ["RB", "Right bumper"],
  back: ["Back", "Back"],
  guide: ["Guide", "Xbox Guide"],
  start: ["Start", "Start"],
};
const playStationLabels = {
  north: ["Tri", "Triangle"],
  west: ["Sq", "Square"],
  east: ["O", "Circle"],
  south: ["X", "Cross"],
  left_bumper: ["L1", "L1"],
  right_bumper: ["R1", "R1"],
  back: ["Create", "Create"],
  guide: ["PS", "PS button"],
  start: ["Options", "Options"],
};

function showDevice({ profile, generation: nextGeneration }) {
  if (inputSocket?.readyState !== WebSocket.OPEN) return;
  generation = nextGeneration;
  const dualsense = profile === "dualsense";
  for (const [name, [label, accessibleName]] of Object.entries(
    dualsense ? playStationLabels : xboxLabels,
  )) {
    const button = document.querySelector(`[data-button="${name}"]`);
    button.textContent = label;
    button.setAttribute("aria-label", accessibleName);
  }
  document.querySelector('[data-trigger="left_trigger"] [data-label]').textContent = dualsense
    ? "L2"
    : "LT";
  document.querySelector('[data-trigger="right_trigger"] [data-label]').textContent = dualsense
    ? "R2"
    : "RT";
  profileSelect.value = profile;
  setConnectionStatus(profiles[profile]);
  connected = profile !== "none";
  connectButton.hidden = true;
  syncControls();
}

async function fetchDevice() {
  const response = await fetch("/device", { cache: "no-store", signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error("Could not get the controller.");
  return response.json();
}

async function connect() {
  connectButton.hidden = true;
  setConnectionStatus("Connecting to the API…", { busy: true });
  let device;
  try {
    device = await fetchDevice();
  } catch {
    failed("API unavailable. Start virtual-gamepad and reconnect.");
    return;
  }
  try {
    await connectInputSocket();
    showDevice(device);
  } catch {
    failed("Could not open the input WebSocket. Reconnect to the API.");
  }
}

profileSelect.addEventListener("change", async () => {
  const profile = profileSelect.value;
  changingDevice = true;
  releaseAll(true);
  if (generation === undefined) {
    changingDevice = false;
    syncControls();
    return;
  }
  connected = false;
  syncControls();
  setConnectionStatus("Switching controller…", { busy: true });
  try {
    const response = await fetch("/device", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "If-Match": `"${generation}"` },
      body: JSON.stringify({ profile }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      const { error } = await response.json();
      showDevice(await fetchDevice());
      if (inputSocket?.readyState === WebSocket.OPEN) {
        setConnectionStatus(error, { error: true });
      }
      return;
    }
    showDevice(await response.json());
  } catch {
    failed("Could not switch controllers. Reconnect to the API.");
  } finally {
    changingDevice = false;
    syncControls();
  }
});

function connectInputSocket() {
  return new Promise((resolve, reject) => {
    const endpoint = new URL("/input", window.location.href);
    endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(endpoint);
    const timeout = setTimeout(() => {
      socket.close();
      reject();
    }, 3000);
    socket.addEventListener("open", () => {
      clearTimeout(timeout);
      inputSocket = socket;
      resolve();
    });
    socket.addEventListener("close", () => {
      clearTimeout(timeout);
      if (inputSocket === socket) failed("Input connection closed. Reconnect to the API.");
      else reject();
    });
    socket.addEventListener("message", ({ data }) => {
      const error = JSON.parse(data);
      if (
        inputSocket === socket &&
        !changingDevice &&
        (error.generation === null || error.generation === generation)
      ) {
        failed(error.error);
      }
    });
  });
}

function sendState(body) {
  if (inputSocket?.readyState !== WebSocket.OPEN) {
    failed("Input connection closed. Reconnect to the API.");
    return;
  }
  if (inputSocket.bufferedAmount > 4096) {
    failed("Input connection fell behind. Reconnect to the API.");
    return;
  }
  inputSocket.send(`{"generation":${generation},"state":${body},"hold_ms":${leaseMs}}`);
  lastInputSent = performance.now();
}

function publish(state) {
  if (!connected) return;
  state.buttons.sort();
  if (gyro.some((axis) => axis !== 0)) state.gyroscope = gyro;
  else delete state.gyroscope;
  const body = JSON.stringify(state);
  if (body === current) return;
  current = body;
  render(state);
  sendState(body);
}

function releaseAll(force = false) {
  stopMotion();
  clearTouchGestures();
  const needsReset = current !== neutral || force;
  if (mode === "bluetooth" && needsReset) waitForNeutral = true;
  current = neutral;
  render(neutralState());
  if (!needsReset || !connected) return;
  sendState(null);
}

function publishGyro(axes) {
  gyro = axes;
  publish(JSON.parse(current));
}

function motionSample(event) {
  if (!phoneMotion || !connected || document.hidden || !event.rotationRate) return;
  const { alpha, beta, gamma } = event.rotationRate;
  const axes = [alpha, beta, gamma];
  if (!axes.every(Number.isFinite)) return;
  lastMotion = performance.now();
  if (lastMotion - lastMotionPublished < 33) return;
  lastMotionPublished = lastMotion;
  if (gyroStatus.textContent !== "Phone motion active")
    gyroStatus.textContent = "Phone motion active";
  publishGyro(axes.map((axis) => Math.round(Math.max(-1600, Math.min(1600, axis)) * 10) / 10));
}

function stopMotion() {
  window.removeEventListener("devicemotion", motionSample);
  phoneMotion = false;
  gyro = [0, 0, 0];
  motionButton.textContent = "Start phone motion";
  motionButton.setAttribute("aria-pressed", "false");
  gyroStatus.textContent = manualGyroStatus;
  syncControls();
}

motionButton.addEventListener("click", async () => {
  if (phoneMotion) {
    stopMotion();
    publishGyro([0, 0, 0]);
    return;
  }
  const target = generation;
  motionPending = true;
  syncControls();
  try {
    if (typeof DeviceMotionEvent.requestPermission === "function") {
      const permission = await DeviceMotionEvent.requestPermission();
      if (permission !== "granted")
        throw new Error("Motion permission was denied. You can use the sliders.");
    }
    if (target !== generation || !connected || changingDevice || document.hidden) return;
    phoneMotion = true;
    for (const slider of gyroSliders) slider.value = "0";
    lastMotion = performance.now();
    lastMotionPublished = 0;
    motionButton.textContent = "Stop phone motion";
    motionButton.setAttribute("aria-pressed", "true");
    gyroStatus.textContent = "Waiting for a motion sample…";
    publishGyro([0, 0, 0]);
    window.addEventListener("devicemotion", motionSample);
  } catch (error) {
    gyroStatus.textContent = error.message || "Motion sensor unavailable. You can use the sliders.";
  } finally {
    motionPending = false;
    syncControls();
  }
});

for (const slider of gyroSliders) {
  slider.addEventListener("input", () =>
    publishGyro(gyroSliders.map((axis) => axis.valueAsNumber)),
  );
}
gyroStatus.textContent = manualGyroStatus;

setInterval(() => {
  if (phoneMotion && performance.now() - lastMotion > 500) {
    gyroStatus.textContent = "Waiting for a motion sample…";
    publishGyro([0, 0, 0]);
  }
  if (connected && current !== neutral && performance.now() - lastInputSent >= 250) {
    sendState(current);
  }
}, 250);

function removeOpposingButtons(state) {
  for (const [first, second] of [
    ["dpad_left", "dpad_right"],
    ["dpad_up", "dpad_down"],
  ]) {
    if (state.buttons.includes(first) && state.buttons.includes(second)) {
      state.buttons = state.buttons.filter((button) => button !== first && button !== second);
    }
  }
  return state;
}

function touchState() {
  const state = neutralState();
  for (const { control, value } of gestures.values()) {
    const { button, stick, trigger } = control.dataset;
    if (button && !state.buttons.includes(button)) state.buttons.push(button);
    if (stick) state[stick] = value;
    if (trigger) state[trigger] = value;
  }
  return removeOpposingButtons(state);
}

function position(control, rect, event) {
  if (!rect) return true;
  if (control.dataset.trigger) {
    return (
      Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * 100) / 100
    );
  }
  const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
  const scale = Math.max(1, Math.hypot(x, y));
  return [Math.round((x / scale) * 100) / 100, Math.round((y / scale) * 100) / 100];
}

function cancelTouchFrame() {
  if (touchFrame === undefined) return;
  cancelAnimationFrame(touchFrame);
  touchFrame = undefined;
}

function clearTouchGestures() {
  cancelTouchFrame();
  gestures.clear();
}

function publishTouchEdge() {
  cancelTouchFrame();
  publish(touchState());
}

function scheduleTouchMotion() {
  if (touchFrame !== undefined) return;
  // Keep the latest coordinates from each finger and publish them together for the next paint.
  touchFrame = requestAnimationFrame(() => {
    touchFrame = undefined;
    publish(touchState());
  });
}

function refreshDragBounds() {
  for (const gesture of gestures.values()) {
    if (gesture.bounds) gesture.bounds = gesture.control.getBoundingClientRect();
  }
}

window.addEventListener("resize", refreshDragBounds);
window.addEventListener("scroll", refreshDragBounds, { passive: true });

function releaseGesture(id) {
  if (gestures.delete(id)) publishTouchEdge();
}

const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
for (const control of controls) {
  control.addEventListener("contextmenu", (event) => event.preventDefault());
  control.addEventListener("pointerdown", (event) => {
    if (control.disabled || event.button !== 0) return;
    event.preventDefault();
    control.setPointerCapture(event.pointerId);
    const bounds = control.dataset.button ? undefined : control.getBoundingClientRect();
    gestures.set(event.pointerId, { control, bounds, value: position(control, bounds, event) });
    publishTouchEdge();
  });
  control.addEventListener("pointermove", (event) => {
    const gesture = gestures.get(event.pointerId);
    if (!gesture?.bounds || gesture.control !== control) return;
    gesture.value = position(control, gesture.bounds, event);
    scheduleTouchMotion();
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    control.addEventListener(event, ({ pointerId }) => releaseGesture(pointerId));
  }
  control.addEventListener("keydown", (event) => {
    const value = control.dataset.stick
      ? arrows[event.key]
      : event.key === " " || event.key === "Enter"
        ? 1
        : undefined;
    if (value === undefined || control.disabled) return;
    event.preventDefault();
    if (event.repeat) return;
    gestures.set(event.code, { control, value });
    publishTouchEdge();
  });
  control.addEventListener("keyup", (event) => {
    if (!gestures.has(event.code)) return;
    event.preventDefault();
    releaseGesture(event.code);
  });
  control.addEventListener("blur", () => {
    for (const [id, gesture] of gestures) {
      if (typeof id === "string" && gesture.control === control) releaseGesture(id);
    }
  });
}

const standardButtons = [
  [0, "south"],
  [1, "east"],
  [2, "west"],
  [3, "north"],
  [4, "left_bumper"],
  [5, "right_bumper"],
  [8, "back"],
  [9, "start"],
  [16, "guide"],
  [10, "left_stick"],
  [11, "right_stick"],
  [12, "dpad_up"],
  [13, "dpad_down"],
  [14, "dpad_left"],
  [15, "dpad_right"],
];

function readStick(gamepad, index) {
  const x = gamepad.axes[index] ?? 0;
  const y = gamepad.axes[index + 1] ?? 0;
  return Math.hypot(x, y) < 0.08 ? [0, 0] : [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
}

function pollGamepad() {
  if (mode !== "bluetooth") return;
  gamepadFrame = requestAnimationFrame(pollGamepad);
  if (changingDevice || !connected || settings.open || document.hidden || !document.hasFocus())
    return;
  let pads;
  try {
    pads = [...navigator.getGamepads()].filter((pad) => pad?.connected);
  } catch {
    setModeStatus("Gamepad input is unavailable in this browser.");
    return;
  }
  let gamepad;
  if (gamepadIndex === undefined) {
    gamepad = pads.find((pad) => pad.mapping === "standard");
  } else {
    gamepad = pads.find((pad) => pad.index === gamepadIndex && pad.mapping === "standard");
    if (!gamepad) {
      releaseAll();
      waitForNeutral = false;
      gamepadIndex = undefined;
    }
  }
  if (!gamepad) {
    setModeStatus(
      pads.length
        ? "Connect a controller with a standard browser mapping."
        : "Pair your controller in system settings, then press a button.",
    );
    return;
  }
  gamepadIndex = gamepad.index;
  const state = removeOpposingButtons({
    buttons: standardButtons
      .filter(([index]) => gamepad.buttons[index]?.pressed)
      .map(([, name]) => name)
      .sort(),
    left_stick: readStick(gamepad, 0),
    right_stick: readStick(gamepad, 2),
    left_trigger: Math.round((gamepad.buttons[6]?.value ?? 0) * 100) / 100,
    right_trigger: Math.round((gamepad.buttons[7]?.value ?? 0) * 100) / 100,
  });
  if (waitForNeutral) {
    if (JSON.stringify(state) !== neutral) {
      setModeStatus("Release the controller inputs to resume.");
      return;
    }
    waitForNeutral = false;
  }
  setModeStatus(gamepad.id || "Controller connected");
  publish(state);
}

for (const input of document.querySelectorAll('input[name="mode"]')) {
  input.addEventListener("change", () => {
    cancelAnimationFrame(gamepadFrame);
    releaseAll();
    mode = input.value;
    gamepadIndex = undefined;
    waitForNeutral = false;
    syncControls();
    if (mode === "bluetooth") {
      setModeStatus("Pair your controller in system settings, then press a button.");
      gamepadFrame = requestAnimationFrame(pollGamepad);
    } else {
      setModeStatus(touchInstructions);
    }
  });
}

settingsButton.addEventListener("click", () => {
  releaseAll();
  settings.showModal();
  syncControls();
});
settings.addEventListener("close", syncControls);

function syncFullscreen() {
  const active = Boolean(document.fullscreenElement);
  const label = active ? "Exit fullscreen" : "Enter fullscreen";
  fullscreenButton.setAttribute("aria-label", label);
  fullscreenButton.title = label;
  fullscreenButton.setAttribute("aria-pressed", String(active));
}

fullscreenButton.hidden = !document.fullscreenEnabled;
if (fullscreenButton.hidden) {
  fullscreenStatus.hidden = false;
  fullscreenStatus.textContent = "Fullscreen is unavailable in this browser.";
}
fullscreenButton.addEventListener("click", async () => {
  releaseAll();
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    fullscreenStatus.hidden = false;
    fullscreenStatus.textContent = "The browser could not open fullscreen.";
    if (!settings.open) settings.showModal();
    syncControls();
  }
});
document.addEventListener("fullscreenchange", syncFullscreen);
syncFullscreen();

window.addEventListener("blur", () => releaseAll());
window.addEventListener("pagehide", () => releaseAll());
document.addEventListener("visibilitychange", () => {
  if (document.hidden) releaseAll();
});
connectButton.addEventListener("click", connect);
resetButton.addEventListener("click", () => releaseAll(true));
syncControls();
void connect();
