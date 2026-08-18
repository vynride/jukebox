/**
 * Ghar Se Door client — wiring between the synced socket, the Web Audio player,
 * and the deck UI. No framework; the DOM is small enough to hold by hand.
 */
import { SyncedSocket, type StationStateMsg, type StationSummary } from "./net";
import { Player } from "./player";
import { enhanceSelect } from "./dropdown";
import { splitWordmark } from "./wordmark";
import { Tick } from "./tick";
import { slugify } from "../lib/station-slug";
import { RANDOM_TRACK_ID } from "../lib/catalog";
import { generateName, sanitizeName } from "../lib/listener-name";
import type { Member } from "./net";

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
const artPrevEl = $("art-prev");
const faceLobbyEl = $("face-lobby");
const faceCreateEl = $("face-create");
const faceStationEl = $("face-station");
const createEl = $("create");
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
const trackSelect = $<HTMLSelectElement>("track-select");
const rosterEl = $("roster");
const syncReadoutEl = $("sync-readout");
const nameBtn = $<HTMLButtonElement>("name-btn");
const introEl = $("intro");
const eventLogEl = $("event-log");
const connStatusEl = $("conn-status");
const wallClockEl = $("wall-clock");

// ── Themed dropdowns ───────────────────────────────────────────────────────
// The native popup takes neither the site's type nor its paper, and its
// options fire no hover events, so each select is drawn as a listbox in front
// of the real (still authoritative) element. The detent tick borrows the
// player's AudioContext — no second context, and silent until the first tap
// has unlocked it.
const tick = new Tick(() => player.context());
enhanceSelect(createVibe, tick);
enhanceSelect(createTrack, tick);
const trackDropdown = enhanceSelect(trackSelect, tick);

// ── The identity block, made to answer the pointer ─────────────────────────
// The wordmark settles like a departure board (one span per letter, rippling
// left to right); the tagline takes the same marker swipe the station names
// take. Both give one tick, on the same rule as everywhere else: one per
// discrete thing you moved onto.
const wordmarkEl = document.querySelector<HTMLElement>(".wordmark");
const taglineEl = document.querySelector<HTMLElement>(".tagline");
if (wordmarkEl) {
  splitWordmark(wordmarkEl);
  wordmarkEl.addEventListener("pointerenter", () => tick.play());
}
taglineEl?.addEventListener("pointerenter", () => tick.play());

let currentState: StationStateMsg | null = null;
/** The slug we arrived on, if this page load came in on a station link. */
let deepLinkSlug: string | null = null;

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
  moody: "train window"
};

function renderStations(list: StationSummary[]): void {
  // Festival-lineup wall: each station is a big type line set straight on
  // the backdrop; the NAME is the click target (no separate join button).
  const entries = list.map((s, i) => {
    const li = document.createElement("li");
    li.className = `lineup-entry vibe-${s.vibe}`;
    li.style.setProperty("--i", String(i)); // stagger the entrance
    li.innerHTML = `
        <button class="lineup-name" type="button">
          <span class="lineup-title"></span>${s.listeners > 0 ? `<sup class="lineup-count">${s.listeners}</sup>` : ""}
        </button>
        <span class="lineup-meta">${VIBE_LABEL[s.vibe] ?? s.vibe} · ${s.listeners > 0 ? `${s.listeners} listening` : "empty"}</span>`;
    li.querySelector(".lineup-title")!.textContent = s.name;
    const btn = li.querySelector("button")!;
    // the lineup is a list you sweep down, same as an open dropdown, so it
    // gets the same detent under the pointer
    btn.addEventListener("pointerenter", () => tick.play());
    btn.addEventListener("click", () => {
      console.log(`[ui] join click: ${s.name}`);
      unlockAudio(); // the click is our user gesture: unlock the AudioContext
      socket.joinStation(s.name);
    });
    return li;
  });

  // The last row of the same list, in the same type, marked as the one that
  // makes rather than joins: it opens /new.
  const create = document.createElement("li");
  create.className = "lineup-entry lineup-entry-create";
  create.style.setProperty("--i", String(list.length));
  create.innerHTML = `
      <button class="lineup-name" type="button">
        <span class="lineup-plus" aria-hidden="true">+</span><span class="lineup-title">create your own station</span>
      </button>
      <span class="lineup-meta">name it after wherever you are</span>`;
  const createBtn = create.querySelector("button")!;
  createBtn.addEventListener("pointerenter", () => tick.play());
  createBtn.addEventListener("click", () => {
    unlockAudio(); // same user gesture, so audio is ready when the station starts
    showCreate();
    createName.focus();
  });
  entries.push(create);

  stationListEl.replaceChildren(...entries);
}

function trackOption(value: string, label: string): HTMLOptionElement {
  const opt = document.createElement("option");
  opt.value = value;
  opt.textContent = label;
  return opt;
}

function fillTrackSelects(): void {
  const options = () => socket.catalog.map((t) => trackOption(t.id, t.title));
  // A new station starts somewhere random unless you deliberately pin a
  // track, so "surprise me" leads the list and is what you get by default.
  // The server treats any id it does not recognise as a roll, so this needs
  // no special case at the other end.
  createTrack.replaceChildren(trackOption(RANDOM_TRACK_ID, "surprise me"), ...options());
  // The in-station changer names real tracks only: you are choosing what the
  // room hears right now, which is not a moment for a dice roll.
  trackSelect.replaceChildren(...options());
}

// ── Routes ─────────────────────────────────────────────────────────────────
// Real paths, no hashes: the lobby is "/" and a station is "/s/<slug>", where
// the slug is the very key the server files that station under. One document
// throughout — every route change is a pushState against the same view.

const STATION_ROUTE = /^\/s\/([^/]+)\/?$/;
const CREATE_ROUTE = "/new";

/** The address-bar path for a station, e.g. "Hostel Room 204" → /s/hostel-room-204 */
function stationPath(name: string): string {
  return `/s/${slugify(name)}`;
}

/** The station slug in the address bar right now, or null in the lobby. */
function routeSlug(): string | null {
  return location.pathname.match(STATION_ROUTE)?.[1] ?? null;
}

/**
 * A few stations wear their own painting, layered over the hero. Keyed by the
 * station SLUG (lib/station-slug.ts). A file that has not landed yet simply
 * doesn't paint — the hero sits underneath as the fallback layer, so a missing
 * image is never a hole. Every station not listed here wears the hero.
 *
 * `pos` is the painting's own crop focus (its background-position) for when
 * the viewport is narrower than the frame: the hero and the bus are quiet on
 * the left and busy on the right, so the shared phone crop favours the left;
 * a painting whose subject sits right says so here.
 */
const STATION_ART: Record<string, { file: string; pos?: string }> = {
  "nh-44-night-run": { file: "bus-night.jpg" }, // the sleeper bus, one light on
  "hostel-room-204": { file: "hostel-lamp.jpg", pos: "72% center" } // the room made home, lamp on
};

function setStationArt(name: string | null): void {
  const art = name ? STATION_ART[slugify(name)] : undefined;
  const style = document.body.style;
  if (art) {
    style.setProperty("--station-art", `url("/img/${art.file}")`);
    if (art.pos) style.setProperty("--station-art-pos", art.pos);
    else style.removeProperty("--station-art-pos");
  } else {
    style.removeProperty("--station-art");
    style.removeProperty("--station-art-pos");
  }
}

/** Move to a path without navigating; repeat calls for the same path are no-ops. */
function route(path: string): void {
  if (location.pathname === path) return;
  history.pushState(null, "", path);
}

// Old shareable links (/#/s/Hostel%20Room%20204) still work: rewrite them to
// the clean path before anything reads the route.
const legacyHash = location.hash.match(/^#\/s\/(.+)$/);
if (legacyHash) {
  history.replaceState(null, "", stationPath(decodeURIComponent(legacyHash[1]!)));
} else if (location.hash) {
  history.replaceState(null, "", location.pathname);
}

/**
 * Swap the page skin. There is only ever one view, so the skin change IS the
 * transition: the outgoing illustration is painted on top of the new one and
 * faded away, and the body class drives the lobby/station layout in place.
 */
function setSkin(next: string, stationName: string | null = null): void {
  const body = document.body;
  if (body.className === next) {
    setStationArt(stationName);
    return;
  }
  // Copy the whole composited backdrop (per-station layer included) onto the
  // fade layer, then swap skins and let it fade out over the new scene.
  const outgoing = getComputedStyle(body, "::before");
  const image = outgoing.backgroundImage;
  const size = outgoing.backgroundSize;
  const position = outgoing.backgroundPosition;
  // class and per-station layer change together, so nothing flashes between
  body.className = next;
  setStationArt(stationName);
  if (!image || image === "none") return;
  artPrevEl.style.backgroundImage = image;
  artPrevEl.style.backgroundSize = size;
  artPrevEl.style.backgroundPosition = position;
  artPrevEl.style.transition = "none";
  artPrevEl.style.opacity = "1";
  void artPrevEl.offsetWidth; // land the reset before the fade starts
  artPrevEl.style.transition = "";
  artPrevEl.style.opacity = "0";
}

/** Show exactly one of the three faces; the others leave the flow entirely. */
function showFace(face: "lobby" | "create" | "station"): void {
  faceLobbyEl.hidden = face !== "lobby";
  faceCreateEl.hidden = face !== "create";
  faceStationEl.hidden = face !== "station";
  createEl.hidden = face !== "create";
}

function showLobby(): void {
  currentState = null;
  player.stop();
  route("/");
  setSkin("skin-lobby");
  // Same view, other face: the station identity gives the wordmark back.
  showFace("lobby");
  positionEl.textContent = "0:00.0";
  durationEl.textContent = "0:00";
  tapeProgressEl.style.width = "0";
}

/** /new — the create form on its own art, still the same single document. */
function showCreate(): void {
  currentState = null;
  player.stop();
  route(CREATE_ROUTE);
  setSkin("skin-create in-create");
  showFace("create");
}

function showStation(state: StationStateMsg): void {
  // The hero becomes the station and the lobby recedes; the URL changes but
  // the document never does. Send /s/<slug> to a friend and they land here.
  showFace("station");
  route(stationPath(state.name));
  // The vibe names the skin (layout hooks); the painting is the hero, with
  // the station's own layer on top if it has one (STATION_ART).
  setSkin(`skin-${state.vibe} in-station`, state.name);
  stationNameEl.textContent = state.name;
  const track = socket.catalog.find((t) => t.id === state.trackId);
  trackTitleEl.textContent = track?.title ?? state.trackId;
  trackSelect.value = state.trackId;
  trackDropdown.sync(); // set in code, so the drawn trigger has to be told
  renderListeners(state.members);
}

/**
 * The room, as people rather than a number.
 *
 * The count line stays — it is the quickest read — but the names underneath
 * are what make a station feel occupied. Yours is marked, because the first
 * thing anyone looks for in a list of names is their own.
 */
function renderListeners(members: Member[]): void {
  const n = members.length;
  listenersEl.textContent = n === 1 ? "1 listening, just you" : `${n} listening`;

  rosterEl.replaceChildren(
    ...members.map((m) => {
      const chip = document.createElement("span");
      chip.className = m.id === socket.clientId ? "who who-you" : "who";
      chip.textContent = m.name;
      return chip;
    })
  );
}

/** The name in the footer, and the one the socket carries. */
function setListenerName(name: string): void {
  const clean = sanitizeName(name) || generateName();
  localStorage.setItem("gsd-name", clean);
  nameBtn.textContent = clean;
  socket.setName(clean);
}

/** Click the footer name to rename yourself; Enter or blur commits it. */
function beginRename(): void {
  const input = document.createElement("input");
  input.className = "name-input";
  input.value = nameBtn.textContent ?? "";
  input.maxLength = 24;
  let done = false;
  const commit = (keep: boolean) => {
    if (done) return;
    done = true;
    input.replaceWith(nameBtn);
    if (keep) setListenerName(input.value);
    nameBtn.focus();
  };
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") commit(true);
    if (ev.key === "Escape") commit(false);
  });
  input.addEventListener("blur", () => commit(true));
  nameBtn.replaceWith(input);
  input.focus();
  input.select();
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
  connStatusEl.textContent = "connected";
  fillTrackSelects();
  renderStations(stations);
  // Shareable station links: /s/<slug> tunes straight into that station. The
  // slug goes to the server as the station name — it slugifies again to the
  // same key — so this is the ordinary post-sync join path, not a second one.
  // (Audio unlocks on the first tap anywhere, per browser autoplay rules.)
  const slug = routeSlug();
  if (slug && !socket.desiredStation) {
    deepLinkSlug = slug;
    socket.joinStation(slug);
  }
});

socket.on("stations", (stations) => renderStations(stations));

// The measured offset is load-bearing (it corrects every scheduling call) but
// it is not the user's business, so it goes to the console, not the page.
socket.on("synced", ({ offsetMs, rttMs }) => {
  console.log(`[sync] offset ${offsetMs.toFixed(0)}ms · best rtt ${rttMs.toFixed(0)}ms`);
  // Shown, not hidden. The sync is the whole app, and a number you can watch
  // re-measure is the difference between believing it and taking it on faith.
  // The keepalive re-runs this every 45s, so it visibly stays alive.
  syncReadoutEl.textContent = `in sync · ${offsetMs >= 0 ? "+" : ""}${offsetMs.toFixed(0)}ms · rtt ${rttMs.toFixed(0)}ms`;
  syncReadoutEl.classList.remove("tick");
  void syncReadoutEl.offsetWidth;
  syncReadoutEl.classList.add("tick");
});

socket.on("station-state", (state) => {
  currentState = state;
  // Join complete — clear any "resyncing…" status left by the reconnect path.
  connStatusEl.textContent = `connected · station: ${state.name}`;
  showStation(state);
  const track = socket.catalog.find((t) => t.id === state.trackId);
  if (!track) return;
  // All scheduling happens inside the player, derived from the broadcast
  // startedAtServerMs and the measured clock offset (socket.serverNow).
  void player
    .playStation(state, track.src, () => socket.serverNow())
    .then(() => {
      // Decoding is the only place a track's length becomes known, so this is
      // where the server hears it and can time the move to the next track.
      // Guarded on the station-state we were called for still being current:
      // a slow decode must not report a stale track's length against a newer
      // anchor. The server checks the same thing, so this is belt and braces.
      const duration = player.durationMs();
      if (duration && currentState?.trackId === state.trackId) {
        socket.reportTrackDuration(state.trackId, duration);
      }
    })
    .catch((err) => logEvent(`audio error: ${err.message}`, "info"));
});

socket.on("member-joined", ({ clientId, members }) => {
  renderListeners(members);
  if (currentState) currentState.members = members;
  // The server tells the whole station, including the person who just walked
  // in — and "Window Seat joined" about yourself reads like a glitch. You are
  // already told you arrived by the station appearing around you.
  if (clientId === socket.clientId) return;
  logEvent(`${nameOf(members, clientId)} joined`, "join");
});

socket.on("member-left", ({ clientId, members }) => {
  renderListeners(members);
  if (currentState) currentState.members = members;
  // The leaver is already out of the list, so fall back to their id.
  logEvent(`${nameOf(members, clientId)} left`, "leave");
});

// A rename: nobody came or went, but the roster reads differently now.
socket.on("roster", ({ members }) => {
  renderListeners(members);
  if (currentState) currentState.members = members;
});

function nameOf(members: Member[], id: string): string {
  return members.find((m) => m.id === id)?.name ?? id;
}

// Someone arriving or leaving gives the count one quiet pulse, so a change in
// the room is felt without anything jumping.
function pulseListeners(): void {
  listenersEl.classList.remove("pulse");
  void listenersEl.offsetWidth;
  listenersEl.classList.add("pulse");
}
socket.on("member-joined", pulseListeners);
socket.on("member-left", pulseListeners);

socket.on("error", ({ message }) => {
  logEvent(message, "info");
  // A link to a station nobody has created (yet): don't dead-end on an error.
  // Drop back to the lobby with the name filled in, so the link turns into an
  // invitation to create it — the same create-or-join the form always did.
  if (deepLinkSlug && !currentState) {
    createName.value = deepLinkSlug;
    deepLinkSlug = null;
    history.replaceState(null, "", "/");
  }
});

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

function leaveToLobby(): void {
  socket.leaveStation();
  showLobby();
  // back in the lobby: drop the station's margin notes and its footer line
  eventLogEl.replaceChildren();
  connStatusEl.textContent = "connected";
}

$("leave-btn").addEventListener("click", leaveToLobby);
$("create-back").addEventListener("click", showLobby);

// Back and forward walk the same single view: no reload, and stepping back out
// of a station really leaves it — membership released, playback stopped.
window.addEventListener("popstate", () => {
  const slug = routeSlug();
  if (!slug) {
    if (currentState || socket.desiredStation) {
      leaveToLobby();
    }
    // "/" and "/new" are both lobby-side: show whichever the history entry is.
    if (location.pathname === CREATE_ROUTE) showCreate();
    else showLobby();
    return;
  }
  // Forward into a station (or across to another one): the normal join path.
  if (currentState && slugify(currentState.name) === slug) return;
  unlockAudio();
  socket.joinStation(slug);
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

// ── Identity and first-run ─────────────────────────────────────────────────

// You arrive already called something. No prompt, no account — a name is
// generated on first visit and remembered, and renaming is one click.
setListenerName(localStorage.getItem("gsd-name") ?? generateName());
nameBtn.addEventListener("click", beginRename);

// The intro earns its place exactly once: the sync is invisible until you
// have opened a second window, and nobody discovers that on their own. It is
// a strip on the bottom dock, so it stays up in a station too.
if (!localStorage.getItem("gsd-intro-seen")) introEl.hidden = false;
$("intro-dismiss").addEventListener("click", () => {
  introEl.hidden = true;
  localStorage.setItem("gsd-intro-seen", "1");
});

// The dock's height changes with the strip (shown, dismissed, wrapped on a
// phone); publish it so the page padding and the event log always clear it.
const dockEl = $("dock");
new ResizeObserver(() => {
  document.documentElement.style.setProperty("--dock-h", `${dockEl.offsetHeight}px`);
}).observe(dockEl);

// Cold load straight onto /new renders the create view in place, same as
// /s/<slug> renders the joined one.
if (location.pathname === CREATE_ROUTE) showCreate();

socket.connect();
