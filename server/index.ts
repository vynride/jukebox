/**
 * Ghar Se Door server — one Node process that:
 *   1. serves the built client (dist/) plus the gitignored media/ drop-in dir
 *   2. owns every station's state and the authoritative clock
 *   3. speaks the ws JSON protocol (see README "Sync design")
 *
 * The server clock (Date.now() here) is the single source of truth. Clients
 * never trust their own wall clock: they measure their offset against this
 * clock via ping/pong sampling and schedule audio from the broadcast
 * `startedAtServerMs` timestamps.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
// The station key and the client's /s/<slug> URL come from the same function.
import { slugify } from "../lib/station-slug";
// Catalog rules (your music wins; stations start somewhere random) live in
// lib/ so they are testable without a filesystem.
import { nextTrackId, preferCassettes, randomTrackId } from "../lib/catalog";
// Listener names are sanitised HERE as well as on the client: the client is
// where a name is typed, but it is not where it can be trusted.
import { sanitizeName } from "../lib/listener-name";
// The same loop maths the client schedules playback with, so the server's
// advance lands on exactly the boundary the clients are already looping at.
import { elapsedAt, loopPosition } from "../lib/sync/clock";

const PORT = Number(process.env.PORT ?? 4600);
/**
 * Interface to bind. Defaults to every interface, which is what you want on a
 * laptop where you may open the app from your phone on the same wifi. Behind
 * a reverse proxy set HOST=127.0.0.1 so the app is reachable only through
 * that proxy and never directly from the internet.
 */
const HOST = process.env.HOST ?? "0.0.0.0";
const ROOT = resolve(import.meta.dirname, "..");
const DIST_DIR = join(ROOT, "dist");
const AUDIO_DIR = join(ROOT, "public", "audio"); // committed royalty-free loops
const MEDIA_DIR = join(ROOT, "media"); // gitignored "bring your own cassette" drop-in

// ---------------------------------------------------------------------------
// Track catalog: whatever the user dropped into media/, else the committed
// loops. The two never mix — see lib/catalog.ts for the rule.
// ---------------------------------------------------------------------------

interface Track {
  id: string;
  title: string;
  src: string;
  kind: "committed" | "cassette";
}

const AUDIO_EXTENSIONS = new Set([".mp3", ".ogg", ".wav", ".m4a", ".flac"]);

function titleFromFilename(file: string): string {
  return file
    .replace(extname(file), "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function scanTracks(): Track[] {
  const tracks: Track[] = [];
  for (const file of readdirSync(AUDIO_DIR).sort()) {
    if (!AUDIO_EXTENSIONS.has(extname(file).toLowerCase())) continue;
    tracks.push({
      id: file.replace(extname(file), ""),
      title: titleFromFilename(file),
      src: `/audio/${file}`,
      kind: "committed"
    });
  }
  // media/ is auto-discovered on every scan — drop a file in, refresh, play.
  // Nothing in here is ever committed (the whole dir is gitignored).
  if (existsSync(MEDIA_DIR)) {
    for (const file of readdirSync(MEDIA_DIR).sort()) {
      if (!AUDIO_EXTENSIONS.has(extname(file).toLowerCase())) continue;
      tracks.push({
        id: `cassette-${file.replace(extname(file), "")}`,
        // No 📼 marker: it existed to tell a cassette apart from a committed
        // loop, and once media/ is populated every row is a cassette.
        title: titleFromFilename(file),
        src: `/media/${encodeURIComponent(file)}`,
        kind: "cassette"
      });
    }
  }
  // One playable file in media/ and the committed loops step aside entirely.
  return preferCassettes(tracks);
}

// ---------------------------------------------------------------------------
// Station state. ONE Map, keyed by the slug of whatever name the user typed.
// There is no preset station list anywhere in the create/join path — the
// seeded stations below go through the exact same createStation() call a
// user's "something nobody's thought of yet" station does.
// ---------------------------------------------------------------------------

type Vibe = "warm" | "warm-night" | "moody";

interface Station {
  id: string;
  name: string;
  vibe: Vibe;
  trackId: string;
  /** Server-clock ms when the current track started — the sync anchor. */
  startedAtServerMs: number;
  members: Map<string, WebSocket>;
  /**
   * How long the current track runs, as reported by the first client to
   * decode it. Null until someone says. The server cannot read this itself
   * without pulling in a media parser, and every client decodes the same
   * bytes, so the client is the cheapest honest source.
   */
  durationMs: number | null;
  /** Pending move to the next track, arming at the end of the current loop. */
  advanceTimer: ReturnType<typeof setTimeout> | null;
}

/** Per-station state, keyed by the user-supplied name (slugified). */
const stations = new Map<string, Station>();

function createStation(name: string, vibe: Vibe, trackId: string): Station {
  // The user's arbitrary station name IS the state key — no allow-list.
  const id = slugify(name);
  if (!id) throw new Error("station name needs at least one letter or number");
  const existing = stations.get(id);
  if (existing) return existing;
  const station: Station = {
    id,
    name,
    vibe,
    trackId,
    // Anchor the station's timeline to the server clock the moment it is
    // born. Every client, present or future, derives its playback position
    // from this one timestamp.
    startedAtServerMs: Date.now(),
    members: new Map(),
    durationMs: null,
    advanceTimer: null
  };
  stations.set(id, station);
  console.log(`[station] created "${name}" (${id}) · vibe=${vibe} · track=${trackId}`);
  return station;
}

function stationSummary(s: Station) {
  return { id: s.id, name: s.name, vibe: s.vibe, trackId: s.trackId, listeners: s.members.size };
}

/**
 * The station-state payload every client schedules playback from.
 * `serverNow` rides along so clients can sanity-check their offset estimate.
 */
function stationState(s: Station, type: "station-state" | "track-change" = "station-state") {
  return {
    type,
    stationId: s.id,
    name: s.name,
    vibe: s.vibe,
    trackId: s.trackId,
    startedAtServerMs: s.startedAtServerMs,
    serverNow: Date.now(),
    members: memberList(s)
  };
}

function broadcast(s: Station, message: object): void {
  const data = JSON.stringify(message);
  for (const ws of s.members.values()) {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
}

function broadcastLobby(): void {
  const data = JSON.stringify({ type: "stations", stations: [...stations.values()].map(stationSummary) });
  for (const ws of wss.clients) {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
}

// ---------------------------------------------------------------------------
// Seeded stations — the stops on the way out of your hometown. Created
// through the normal createStation() path at boot, exactly as if three users
// had typed these names into the create form. One per vibe. (They once each
// had their own painting; see public/img/CREDITS.md for the current state.)
// ---------------------------------------------------------------------------

function seedStations(tracks: Track[]): void {
  // Each seed rolls independently, so two stations may land on the same track
  // when the catalog is small. They re-roll on every server start, because
  // stations live in memory only.
  const roll = () => randomTrackId(tracks);
  createStation("Kota Express", "moody", roll()); // the coaching train, leaving at dusk
  createStation("NH-44 Night Run", "warm-night", roll()); // overnight bus back to the city
  createStation("Hostel Room 204", "warm", roll()); // first night away, rain on the window
}

// ---------------------------------------------------------------------------
// Auto-advance: a station moves on when its track finishes.
//
// The SERVER decides, never the client. Every listener has to land on the
// same next track at the same instant, and clients each rolling their own
// would scatter a room across the catalog. Clients only report how long the
// track is; this file owns the choice and the timing.
// ---------------------------------------------------------------------------

/** Bounds on a client-reported duration. Outside these it is not a track. */
const MIN_DURATION_MS = 1_000;
const MAX_DURATION_MS = 30 * 60_000;

function clearAdvance(s: Station): void {
  if (s.advanceTimer !== null) {
    clearTimeout(s.advanceTimer);
    s.advanceTimer = null;
  }
}

/**
 * Arm the move for the end of the loop currently playing.
 *
 * Deliberately NOT `startedAt + duration`: a station nobody joined for an
 * hour is many loops past that, and firing immediately would yank the track
 * out from under whoever just arrived — the late joiner is supposed to land
 * mid-track and stay there. Taking the position within the current loop and
 * waiting out its remainder lands on a boundary where every client's
 * `loop = true` has just wrapped to zero, so the change is seamless.
 */
function scheduleAdvance(s: Station): void {
  clearAdvance(s);
  if (s.durationMs === null) return;
  // Nothing to move to: one track (or none) means the station simply loops.
  if (scanTracks().length < 2) return;
  const position = loopPosition(elapsedAt(s.startedAtServerMs, Date.now()), s.durationMs);
  s.advanceTimer = setTimeout(() => advanceStation(s), s.durationMs - position);
}

function advanceStation(s: Station): void {
  s.advanceTimer = null;
  // An empty room does not need shuffling for ever. Go dormant; the next
  // client to join decodes the track, reports its length, and this restarts.
  if (s.members.size === 0) {
    s.durationMs = null;
    return;
  }
  const next = nextTrackId(scanTracks(), s.trackId);
  if (!next || next === s.trackId) {
    s.durationMs = null; // catalog shrank under us; wait to be told again
    return;
  }
  s.trackId = next;
  // A new track is a new timeline: every client reschedules from this anchor.
  s.startedAtServerMs = Date.now();
  s.durationMs = null; // unknown until a client decodes the new one
  console.log(`[track] station ${s.id} advanced to ${next}`);
  broadcast(s, stationState(s, "track-change"));
  broadcastLobby();
}

// ---------------------------------------------------------------------------
// WebSocket protocol.
// ---------------------------------------------------------------------------

const wss = new WebSocketServer({ noServer: true });
let nextClientId = 1;

interface ClientCtx {
  id: string;
  stationId: string | null;
}

/**
 * What each connected listener is called, keyed by client id.
 *
 * Kept beside the stations rather than inside them because a name belongs to
 * a person, not to a room: carry it from station to station, and drop it when
 * they disconnect. The id stays the identity — this is only what people read.
 */
const listenerNames = new Map<string, string>();

/** The roster a client renders: ids paired with names, names falling back. */
function memberList(s: Station): { id: string; name: string }[] {
  return [...s.members.keys()].map((id) => ({ id, name: listenerNames.get(id) ?? id }));
}

function joinStation(ctx: ClientCtx, ws: WebSocket, name: string): void {
  // Joining uses the same arbitrary-name → slug lookup as creation; a join
  // for a name that doesn't exist yet simply fails politely (client offers
  // to create it). No hardcoded list is consulted anywhere.
  const id = slugify(name);
  const station = stations.get(id);
  if (!station) {
    ws.send(JSON.stringify({ type: "error", message: `no station called "${name}" yet` }));
    return;
  }
  if (ctx.stationId && ctx.stationId !== id) leaveStation(ctx, ws);
  station.members.set(ctx.id, ws);
  ctx.stationId = id;
  // Distinct JOIN log line (leave has its own, different, line below).
  console.log(`[join] client ${ctx.id} → station ${station.id}`);
  // The joiner gets the full station state — including startedAtServerMs,
  // from which it computes its non-zero mid-track elapsed position.
  ws.send(JSON.stringify(stationState(station)));
  broadcast(station, { type: "member-joined", clientId: ctx.id, members: memberList(station) });
  broadcastLobby();
}

function leaveStation(ctx: ClientCtx, ws: WebSocket): void {
  if (!ctx.stationId) return;
  const station = stations.get(ctx.stationId);
  ctx.stationId = null;
  if (!station || !station.members.has(ctx.id)) return;
  // Remove this client from the station's membership…
  station.members.delete(ctx.id);
  // …with a LEAVE log line distinct from the join line above.
  console.log(`[leave] client ${ctx.id} ← station ${station.id}`);
  // The station itself keeps playing: its startedAtServerMs is untouched by
  // members coming or going, so a dropped client resyncs into a timeline
  // that never stopped.
  broadcast(station, { type: "member-left", clientId: ctx.id, members: memberList(station) });
  broadcastLobby();
}

wss.on("connection", (ws) => {
  const ctx: ClientCtx = { id: `c${nextClientId++}`, stationId: null };
  console.log(`[connect] client ${ctx.id}`);

  ws.send(
    JSON.stringify({
      type: "hello",
      clientId: ctx.id,
      serverNow: Date.now(),
      catalog: scanTracks(),
      stations: [...stations.values()].map(stationSummary)
    })
  );

  ws.on("message", (raw) => {
    let msg: any;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    switch (msg.type) {
      // What this listener is called. Sent once as soon as the socket opens,
      // and again whenever they rename themselves. Sanitised here regardless
      // of what the client did with it, then broadcast so the station's
      // roster updates live for everyone already in the room.
      case "set-name": {
        const cleaned = sanitizeName(String(msg.name ?? ""));
        if (!cleaned) return; // nothing usable; keep whatever they had
        if (listenerNames.get(ctx.id) === cleaned) return;
        listenerNames.set(ctx.id, cleaned);
        const station = ctx.stationId ? stations.get(ctx.stationId) : null;
        if (station) broadcast(station, { type: "roster", members: memberList(station) });
        break;
      }

      case "ping":
        // NTP-style clock sampling: echo the client's t0 back untouched and
        // stamp the server clock. The client turns (t0, serverNow, t1) into
        // an offset sample — see lib/sync/clock.ts.
        ws.send(JSON.stringify({ type: "pong", t0: msg.t0, serverNow: Date.now() }));
        break;

      case "create-station": {
        const name = String(msg.name ?? "");
        const vibe: Vibe = ["warm", "warm-night", "moody"].includes(msg.vibe) ? msg.vibe : "warm";
        const catalog = scanTracks();
        // A pinned track wins. Anything the catalog does not recognise rolls
        // instead — which is how RANDOM_TRACK_ID ("surprise me") is honoured,
        // and equally how a stale id from an old tab stops being a dead end.
        const trackId = catalog.find((t) => t.id === msg.trackId)?.id ?? randomTrackId(catalog);
        try {
          createStation(name, vibe, trackId);
        } catch (err) {
          ws.send(JSON.stringify({ type: "error", message: (err as Error).message }));
          return;
        }
        joinStation(ctx, ws, name);
        break;
      }

      case "join-station":
        joinStation(ctx, ws, String(msg.name ?? ""));
        break;

      case "leave-station":
        leaveStation(ctx, ws);
        break;

      case "change-track": {
        if (!ctx.stationId) return;
        const station = stations.get(ctx.stationId);
        if (!station) return;
        const track = scanTracks().find((t) => t.id === msg.trackId);
        if (!track) return;
        station.trackId = track.id;
        // New track ⇒ new timeline anchor, broadcast to every member so all
        // clients rescheduled from the same instant.
        station.startedAtServerMs = Date.now();
        // A hand-picked track cancels the pending auto-advance: its length is
        // not known yet, and the old timer belongs to a track that is gone.
        clearAdvance(station);
        station.durationMs = null;
        console.log(`[track] station ${station.id} now playing ${track.id}`);
        broadcast(station, stationState(station, "track-change"));
        broadcastLobby();
        break;
      }

      // A client finished decoding and is telling us how long the track runs.
      // This is what lets the server time the move to the next one.
      case "track-duration": {
        if (!ctx.stationId) return;
        const station = stations.get(ctx.stationId);
        if (!station) return;
        // Only a report about the track actually on the deck counts. A client
        // that was still decoding the previous one must not arm a timer
        // against the new anchor.
        if (String(msg.trackId ?? "") !== station.trackId) return;
        // First report wins; the rest would only re-arm the same timer.
        if (station.durationMs !== null) return;
        const reported = Number(msg.durationMs);
        if (!Number.isFinite(reported) || reported < MIN_DURATION_MS || reported > MAX_DURATION_MS) return;
        station.durationMs = reported;
        scheduleAdvance(station);
        break;
      }
    }
  });

  ws.on("close", () => {
    // A vanished socket (tab closed, wifi dropped, laptop lid shut) is
    // removed from its station's membership immediately — same path as an
    // explicit leave, so the [leave] log fires and everyone else's
    // listener count updates.
    console.log(`[disconnect] client ${ctx.id}`);
    leaveStation(ctx, ws);
    // The name belongs to the connection; a new one gets a fresh id anyway.
    listenerNames.delete(ctx.id);
  });
});

// ---------------------------------------------------------------------------
// Static file serving: dist/ (built client, includes /audio) and media/.
// ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  // The illustrations, and the link-preview card. Browsers sniff a
  // background-image regardless of type, which is why their absence went
  // unnoticed, but link scrapers read the content-type and skip anything
  // that is not declared an image.
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac"
};

/** The client-side routes the shell is served for: /s/<slug> and /new. */
const CLIENT_ROUTES = /^\/(?:s\/[^/]+|new)\/?$/;

function serveFile(res: ServerResponse, filePath: string): void {
  const stat = statSync(filePath);
  res.writeHead(200, {
    "content-type": MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream",
    "content-length": stat.size,
    "cache-control": "no-cache"
  });
  createReadStream(filePath).pipe(res);
}

function handleRequest(req: IncomingMessage, res: ServerResponse): void {
  const url = decodeURIComponent((req.url ?? "/").split("?")[0]!);
  // Reject path traversal before touching the filesystem.
  const safePath = normalize(url).replace(/^(\.\.[/\\])+/, "");

  try {
    if (safePath.startsWith("/media/")) {
      const filePath = resolve(MEDIA_DIR, safePath.slice("/media/".length));
      // Containment check includes the trailing separator so a sibling dir
      // like media-evil/ can never pass as inside media/.
      if (filePath.startsWith(MEDIA_DIR + sep) && existsSync(filePath) && statSync(filePath).isFile()) {
        serveFile(res, filePath);
        return;
      }
    } else {
      const filePath = resolve(DIST_DIR, safePath === "/" ? "index.html" : `.${safePath}`);
      if (filePath.startsWith(DIST_DIR + sep) && existsSync(filePath) && statSync(filePath).isFile()) {
        serveFile(res, filePath);
        return;
      }
      // SPA fallback, deliberately narrow: /s/<slug> and /new are client
      // routes, not files on disk, so a cold GET of either gets the app shell
      // and the client renders it in place. Nothing else falls back to HTML.
      if (CLIENT_ROUTES.test(safePath)) {
        const shell = join(DIST_DIR, "index.html");
        if (existsSync(shell)) {
          serveFile(res, shell);
          return;
        }
      }
    }
  } catch {
    /* fall through to 404 */
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found");
}

// ---------------------------------------------------------------------------
// Boot.
// ---------------------------------------------------------------------------

mkdirSync(MEDIA_DIR, { recursive: true });
seedStations(scanTracks());

const server = createServer(handleRequest);
server.on("upgrade", (req, socket, head) => {
  if (req.url?.startsWith("/ws")) {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  } else {
    socket.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Ghar Se Door chalu hai → http://${HOST}:${PORT}  (ws on /ws)`);
  if (!existsSync(DIST_DIR)) {
    console.log(`note: dist/ missing — run \`npm run build\` first (or use \`npm run dev\` for HMR)`);
  }
});
