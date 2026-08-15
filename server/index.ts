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
import { preferCassettes, randomTrackId } from "../lib/catalog";

const PORT = Number(process.env.PORT ?? 4600);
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
    members: new Map()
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
    members: [...s.members.keys()]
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
// had typed these names into the create form. One per vibe, so no two
// stations wear the same illustration (see public/img/CREDITS.md).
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
// WebSocket protocol.
// ---------------------------------------------------------------------------

const wss = new WebSocketServer({ noServer: true });
let nextClientId = 1;

interface ClientCtx {
  id: string;
  stationId: string | null;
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
  broadcast(station, { type: "member-joined", clientId: ctx.id, members: [...station.members.keys()] });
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
  broadcast(station, { type: "member-left", clientId: ctx.id, members: [...station.members.keys()] });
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
        console.log(`[track] station ${station.id} now playing ${track.id}`);
        broadcast(station, stationState(station, "track-change"));
        broadcastLobby();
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

server.listen(PORT, () => {
  console.log(`Ghar Se Door chalu hai → http://localhost:${PORT}  (ws on /ws)`);
  if (!existsSync(DIST_DIR)) {
    console.log(`note: dist/ missing — run \`npm run build\` first (or use \`npm run dev\` for HMR)`);
  }
});
