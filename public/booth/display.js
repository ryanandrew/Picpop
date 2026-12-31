import { openSession } from "./access.js";
import { renderSVG } from "./vendor/qr.js";
import { Playlist } from "./playlist.js";

const $ = selector => document.querySelector(selector);
const playlist = new Playlist();
const stage = $("#stage");
const settings = $("#settings");
const duration = $("#duration");
const shuffle = $("#shuffle");
const showQR = $("#show-qr");
const pause = $("#pause");
const next = $("#next");
const fullscreen = $("#fullscreen");
const status = $("#status");
let timer, hideTimer, current;
let loading = false;
let paused = false;

function showInvite(invite) {
  const url = new URL("./", location.href);
  if (invite) url.hash = invite;
  const qr = renderSVG(url.href, { border: 4, ecc: "M" });
  for (const img of document.querySelectorAll(".qr")) {
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(qr);
  }
  for (const link of document.querySelectorAll("a")) link.href = url.href;
}

function schedule() {
  clearTimeout(timer);
  if (!paused && playlist.photos.size) timer = setTimeout(advance, Number(duration.value) * 1000);
}

function showControls() {
  clearTimeout(hideTimer);
  document.body.classList.remove("idle");
  if (!paused && settings.hidden && current) {
    hideTimer = setTimeout(() => document.body.classList.add("idle"), 4000);
  }
}

function setLabel(button, text) {
  button.title = text;
  button.setAttribute("aria-label", text);
}

function setPaused(value) {
  paused = value;
  $("#play-icon").toggleAttribute("hidden", !paused);
  $("#pause-icon").toggleAttribute("hidden", paused);
  setLabel(pause, paused ? "Resume slideshow" : "Pause slideshow");
  showControls();
  schedule();
}

function waiting() {
  current = null;
  stage.hidden = pause.hidden = next.hidden = true;
  $("#waiting").hidden = false;
  $("#frame").replaceChildren();
  document.body.classList.remove("live");
  setPaused(false);
}

async function advance() {
  if (loading) return;
  clearTimeout(timer);
  const photo = playlist.next();
  if (!photo) return waiting();
  if (photo.id === current) return schedule();

  loading = true;
  const image = new Image();
  image.alt = photo.caption || "Shared photo";
  image.src = "api/photos/" + photo.id;
  try {
    // Keep the previous photo in view until its replacement is ready.
    await image.decode();
    if (!playlist.photos.has(photo.id)) return;
    const backdrop = image.cloneNode();
    backdrop.className = "blur";
    backdrop.alt = "";
    $("#frame").replaceChildren(backdrop, image);
    $("#message").textContent = photo.caption;
    $("#byline").textContent = photo.name;
    $("#lower").classList.toggle("plain", !photo.caption && !photo.name);
    $("#waiting").hidden = true;
    stage.hidden = pause.hidden = false;
    document.body.classList.add("live");
    const first = !current;
    current = photo.id;
    if (first) showControls();
  } catch {
    status.textContent = "Couldn’t load a photo. Retrying…";
    status.hidden = false;
  } finally {
    loading = false;
    schedule();
  }
}

async function poll() {
  try {
    const response = await fetch("api/photos", { cache: "no-store" });
    if (response.status === 403) {
      location.reload();
      return;
    }
    if (!response.ok) throw new Error();
    playlist.sync(await response.json());
    status.hidden = true;
    next.hidden = playlist.photos.size < 2;
    if (!playlist.photos.has(current)) advance();
  } catch {
    status.textContent = "Reconnecting to the booth…";
    status.hidden = false;
  } finally {
    setTimeout(poll, 5000);
  }
}

function applySettings() {
  playlist.setShuffle(shuffle.checked);
  $("#join").hidden = !showQR.checked;
  schedule();
}

try {
  const saved = JSON.parse(localStorage.getItem("picpop.settings"));
  if (saved) {
    if ([...duration.options].some(option => option.value === saved.seconds)) duration.value = saved.seconds;
    shuffle.checked = saved.shuffle !== false;
    showQR.checked = saved.qr !== false;
  }
} catch { /* Local storage may be unavailable in a TV browser. */ }
applySettings();
settings.onchange = () => {
  applySettings();
  try {
    localStorage.setItem("picpop.settings", JSON.stringify({
      seconds: duration.value, shuffle: shuffle.checked, qr: showQR.checked
    }));
  } catch { /* In-memory settings still work. */ }
};

function openSettings(open) {
  settings.hidden = !open;
  $("#toggle").setAttribute("aria-expanded", String(open));
  showControls();
}
$("#toggle").onclick = () => openSettings(settings.hidden);
pause.onclick = () => setPaused(!paused);
next.onclick = advance;
document.addEventListener("pointermove", showControls);
document.addEventListener("pointerdown", event => {
  if (!settings.hidden && !event.target.closest("#settings, #toggle")) openSettings(false);
  showControls();
});
document.addEventListener("focusin", showControls);
document.addEventListener("keydown", event => {
  showControls();
  if (event.key === "Escape") openSettings(false);
  if (!current || !settings.hidden || event.target.closest("input, select, button, a")) return;
  if (event.key === "ArrowRight") advance();
  if (event.code === "Space") {
    event.preventDefault();
    setPaused(!paused);
  }
});

fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    status.textContent = "Fullscreen isn’t available in this browser.";
    status.hidden = false;
  }
};
document.addEventListener("fullscreenchange", () => {
  const expanded = !!document.fullscreenElement;
  $("#expand").toggleAttribute("hidden", expanded);
  $("#shrink").toggleAttribute("hidden", !expanded);
  setLabel(fullscreen, expanded ? "Exit fullscreen" : "Enter fullscreen");
  showControls();
});

const rotate = $("#rotate");
rotate.onclick = async () => {
  if (!confirm("Replace the QR code? Old links and existing guest sessions will stop working.")) return;
  rotate.disabled = true;
  const note = $("#rotate-note");
  try {
    const response = await fetch("api/rotate", { method: "POST" });
    if (!response.ok) throw new Error();
    showInvite((await response.json()).invite);
    note.textContent = "New QR code active. Refresh any other displays.";
  } catch {
    note.textContent = "Couldn’t confirm the change. Reload this display.";
  } finally {
    note.hidden = false;
    rotate.disabled = false;
  }
};

openSession("display").then(session => {
  if (!session) {
    $("#locked h1").textContent = "Private display";
    $("#locked p").textContent = "Open the organizer’s private display link on this screen.";
    return;
  }
  showInvite(session.invite);
  rotate.hidden = !!session.demo;
  $("#locked").hidden = true;
  $("header").hidden = $("#waiting").hidden = false;
  poll();
}).catch(() => {
  $("#locked h1").textContent = "Can’t reach the booth";
  $("#locked p").textContent = "Check your connection and reopen the private display link.";
});
