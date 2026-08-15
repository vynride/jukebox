/**
 * Ghar Se Door client — wiring between the synced socket, the Web Audio player,
 * and the deck UI. No framework; the DOM is small enough to hold by hand.
 */
import { SyncedSocket, type StationStateMsg, type StationSummary } from "./net";
import { Player } from "./player";

// ── Service worker: hand-written, lives at public/sw.js, committed. ────────
if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("/sw.js")
    .catch((err) => console.warn("sw registration failed", err));
}

const socket = new SyncedSocket();
const player = new Player();

// ── DOM handles ────────────────────────────────────────────────────────────
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const lobbyEl = $("lobby");
const stationEl = $("station");
const stationListEl = $("station-list");
const createForm = $<HTMLFormElement>("create-form");
const createName = $<HTMLInputElement>("create-name");
const createVibe = $<HTMLSelectElement>("create-vibe");
const createTrack = $<HTMLSelectElement>("create-track");
const stationNameEl = $("station-name");
const trackTitleEl = $("track-title");
const positionEl = $("position");
const durationEl = $("duration");
const tapeProgressEl = $("tape-progress");
const listenersEl = $("listeners");
const syncBadgeEl = $("sync-badge");
const trackSelect = $<HTMLSelectElement>("track-select");
const eventLogEl = $("event-log");
const connStatusEl = $("conn-status");
const wallClockEl = $("wall-clock");

let currentState: StationStateMsg | null = null;

/**
 * Unlock the AudioContext from a user gesture. Joining a station must never
 * fail because audio couldn't unlock — the membership/sync layer works
 * regardless, and playback errors surface in the event log instead.
 */
function unlockAudio(): void {
  try {
    player.ensureContext();
  } catch (err) {
    console.warn("audio unlock failed", err);
  }
}

// ── Rendering ──────────────────────────────────────────────────────────────

const VIBE_LABEL: Record<string, string> = {
  warm: "window seat",
  "warm-night": "night bus",
  moody: "platform"
};

function renderStations(list: StationSummary[]): void {
  // Festival-lineup wall: each station is a big type line set straight on
  // the backdrop; the NAME is the click target (no separate join button).
  stationListEl.replaceChildren(
    ...list.map((s, i) => {
      const li = document.createElement("li");
      li.className = `lineup-entry lineup-tier-${(i % 3) + 1} vibe-${s.vibe}`;
      const label = s.listeners === 1 ? "1 log" : `${s.listeners} log`;
      li.innerHTML = `
        <button class="lineup-name" type="button">
          <span class="lineup-title"></span>${s.listeners > 0 ? `<sup class="lineup-count">${s.listeners}</sup>` : ""}
        </button>
        <span class="lineup-meta">${VIBE_LABEL[s.vibe] ?? s.vibe} · ${s.listeners > 0 ? `${label} door se sun rahe hain` : "dabba khaali hai"}</span>`;
      li.querySelector(".lineup-title")!.textContent = s.name;
      li.querySelector("button")!.addEventListener("click", () => {
        console.log(`[ui] join click: ${s.name}`);
        unlockAudio(); // the click is our user gesture: unlock the AudioContext
        socket.joinStation(s.name);
      });
      return li;
    })
  );
}

function fillTrackSelects(): void {
  for (const select of [createTrack, trackSelect]) {
    select.replaceChildren(
      ...socket.catalog.map((t) => {
        const opt = document.createElement("option");
        opt.value = t.id;
        opt.textContent = t.title;
        return opt;
      })
    );
  }
}

function showLobby(): void {
  currentState = null;
  player.stop();
  history.replaceState(null, "", "#");
  document.body.className = "skin-warm";
  stationEl.hidden = true;
  lobbyEl.hidden = false;
}

function showStation(state: StationStateMsg): void {
  lobbyEl.hidden = true;
  stationEl.hidden = false;
  // Keep the URL shareable: send this link to a friend, they land tuned in.
  history.replaceState(null, "", `#/s/${encodeURIComponent(state.name)}`);
  // Per-station theming: the station's vibe picks the visual skin.
  document.body.className = `skin-${state.vibe}`;
  stationNameEl.textContent = state.name;
  const track = socket.catalog.find((t) => t.id === state.trackId);
  trackTitleEl.textContent = track?.title ?? state.trackId;
  trackSelect.value = state.trackId;
  renderListeners(state.members);
}

function renderListeners(members: string[]): void {
  const n = members.length;
  listenersEl.textContent = n === 1 ? "abhi akele ho — 1 log" : `${n} log door se sun rahe hain`;
}

function logEvent(text: string, kind: "join" | "leave" | "info"): void {
  const li = document.createElement("li");
  li.className = `event event-${kind}`;
  li.textContent = text;
  eventLogEl.prepend(li);
  while (eventLogEl.children.length > 6) eventLogEl.lastChild?.remove();
}

function fmtMs(ms: number, tenths = false): string {
  const total = ms / 1000;
  const m = Math.floor(total / 60);
  const s = Math.floor(total % 60);
  const base = `${m}:${String(s).padStart(2, "0")}`;
  return tenths ? `${base}.${Math.floor((total % 1) * 10)}` : base;
}

// ── Socket events ──────────────────────────────────────────────────────────

socket.on("hello", ({ stations }) => {
  connStatusEl.textContent = `PNR ${socket.clientId} · coach SL · status: sun rahe hain`;
  fillTrackSelects();
  renderStations(stations);
  // Shareable station links: /#/s/<name> tunes straight into that station.
  // (Audio unlocks on the first tap anywhere, per browser autoplay rules.)
  const shared = location.hash.match(/^#\/s\/(.+)$/);
  if (shared && !socket.desiredStation) {
    socket.joinStation(decodeURIComponent(shared[1]!));
  }
});

socket.on("stations", (stations) => renderStations(stations));

socket.on("synced", ({ offsetMs, rttMs }) => {
  syncBadgeEl.textContent = `sync: offset ${offsetMs >= 0 ? "+" : ""}${offsetMs.toFixed(0)}ms · rtt ${rttMs.toFixed(0)}ms`;
});

socket.on("station-state", (state) => {
  currentState = state;
  // Join complete — clear any "resyncing…" status left by the reconnect path.
  connStatusEl.textContent = `PNR ${socket.clientId} · coach SL · status: sun rahe hain`;
  showStation(state);
  const track = socket.catalog.find((t) => t.id === state.trackId);
  if (!track) return;
  // All scheduling happens inside the player, derived from the broadcast
  // startedAtServerMs and the measured clock offset (socket.serverNow).
  void player
    .playStation(state, track.src, () => socket.serverNow())
    .catch((err) => logEvent(`audio error: ${err.message}`, "info"));
});

socket.on("member-joined", ({ clientId, members }) => {
  renderListeners(members);
  if (currentState) currentState.members = members;
  logEvent(`${clientId} chadh gaya`, "join");
});

socket.on("member-left", ({ clientId, members }) => {
  renderListeners(members);
  if (currentState) currentState.members = members;
  logEvent(`${clientId} utar gaya`, "leave");
});

socket.on("error", ({ message }) => logEvent(message, "info"));

socket.on("status", (text) => {
  connStatusEl.textContent = text;
});

// ── UI events ──────────────────────────────────────────────────────────────

createForm.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const name = createName.value.trim();
  if (!name) return;
  console.log(`[ui] create submit: ${name}`);
  unlockAudio(); // user gesture → unlock audio
  socket.createStation(name, createVibe.value, createTrack.value);
  createName.value = "";
});

$("leave-btn").addEventListener("click", () => {
  socket.leaveStation();
  showLobby();
});

trackSelect.addEventListener("change", () => socket.changeTrack(trackSelect.value));

// ── Clocks & readouts ──────────────────────────────────────────────────────

// The verification readout: the playhead position computed from the
// corrected clock. Two synced tabs show the same number.
setInterval(() => {
  const pos = player.positionMs(() => socket.serverNow());
  const dur = player.durationMs();
  if (pos !== null && dur) {
    positionEl.textContent = fmtMs(pos, true);
    durationEl.textContent = fmtMs(dur);
    tapeProgressEl.style.width = `${(pos / dur) * 100}%`;
  }
}, 100);

// The trend's beloved local-time wall clock.
setInterval(() => {
  wallClockEl.textContent = new Date()
    .toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })
    .toLowerCase();
}, 1000);

// Browsers only let audio start after a user gesture; any tap anywhere
// counts, so a shared-link visitor just taps once and is in sync.
document.addEventListener("pointerdown", unlockAudio);

socket.connect();
