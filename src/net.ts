/**
 * WebSocket client with clock synchronization and resilient reconnect.
 *
 * Every time a socket opens (first connect AND every reconnect) we re-measure
 * the clock offset against the server before doing anything else — a laptop
 * that slept through a wifi drop may wake with a very different clock error.
 */
import { estimateOffset, sampleOffset, type OffsetSample } from "../lib/sync/clock";

export interface Track {
  id: string;
  title: string;
  src: string;
  kind: "committed" | "cassette";
}

export interface StationSummary {
  id: string;
  name: string;
  vibe: string;
  trackId: string;
  listeners: number;
}

/** One listener in a station's roster: the id is identity, the name is read. */
export interface Member {
  id: string;
  name: string;
}

export interface StationStateMsg {
  type: "station-state" | "track-change";
  stationId: string;
  name: string;
  vibe: string;
  trackId: string;
  /** Server-clock timestamp the current track started at — the sync anchor. */
  startedAtServerMs: number;
  serverNow: number;
  members: Member[];
}

type Events = {
  synced: { offsetMs: number; rttMs: number };
  hello: { clientId: string; catalog: Track[]; stations: StationSummary[] };
  stations: StationSummary[];
  "station-state": StationStateMsg;
  "member-joined": { clientId: string; members: Member[] };
  "member-left": { clientId: string; members: Member[] };
  /** The roster changed without anyone arriving or leaving — a rename. */
  roster: { members: Member[] };
  error: { message: string };
  status: string;
};

const PING_COUNT = 7;

/**
 * How often to re-measure the clock offset on a live connection.
 *
 * Two jobs. Proxies close idle WebSockets — Cloudflare drops one after about
 * 100 seconds of silence — and this app is otherwise mute between joins, so
 * without traffic every listener would be dropped and reconnect on a loop.
 * It also keeps the offset honest: one measurement taken at connect slowly
 * goes stale as the two clocks drift apart.
 */
const KEEPALIVE_MS = 45_000;

export class SyncedSocket {
  clientId = "?";
  catalog: Track[] = [];
  stations: StationSummary[] = [];
  /** Estimated (serverClock − localClock), refreshed on every (re)connect. */
  offsetMs = 0;
  bestRttMs = Infinity;

  /** The station we want to be in — survives reconnects. */
  desiredStation: string | null = null;

  /** What this listener is called. Survives reconnects, same as the station. */
  private listenerName: string | null = null;

  /** A create requested before offset sampling finished; sent post-sync. */
  private pendingCreate: { name: string; vibe: string; trackId: string } | null = null;

  private ws: WebSocket | null = null;
  private attempt = 0;
  /** True once offset sampling has finished for the current connection. */
  private syncedThisConnection = false;
  private samples: OffsetSample[] = [];
  private pingT0 = 0;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  /**
   * True when the current sampling round is a periodic refresh rather than
   * this connection's first sync. A refresh updates the offset and stops
   * there — it must NOT re-run the post-sync actions (flushing a pending
   * create, rejoining the station), or a listener would re-join their own
   * station every 45 seconds.
   */
  private refreshOnly = false;
  private closedByUs = false;
  private listeners = new Map<keyof Events, Set<(payload: never) => void>>();

  on<K extends keyof Events>(type: K, fn: (payload: Events[K]) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn as (payload: never) => void);
  }

  private emit<K extends keyof Events>(type: K, payload: Events[K]): void {
    for (const fn of this.listeners.get(type) ?? []) (fn as (p: Events[K]) => void)(payload);
  }

  /** The server clock, reconstructed locally: local time + measured offset. */
  serverNow(): number {
    return Date.now() + this.offsetMs;
  }

  connect(): void {
    this.closedByUs = false;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    this.ws = new WebSocket(`${proto}//${location.host}/ws`);

    this.ws.addEventListener("open", () => {
      this.attempt = 0;
      this.syncedThisConnection = false;
      // A refresh interrupted by the drop must not leave this set, or this
      // connection's first sync would be mistaken for a refresh and skip the
      // rejoin — the listener would come back silent, outside their station.
      this.refreshOnly = false;
      // Step 1 of every connection: measure the clock offset BEFORE any
      // playback decisions. Reconnects re-run this too.
      // Say who we are before anything else, so the roster is right the
      // moment we land in a station — and again after every reconnect, since
      // the server drops the name with the old socket.
      if (this.listenerName) this.send({ type: "set-name", name: this.listenerName });
      this.beginOffsetSampling();
      this.startKeepalive();
    });

    this.ws.addEventListener("message", (ev) => this.handleMessage(String(ev.data)));

    this.ws.addEventListener("close", () => {
      this.stopKeepalive();
      if (this.closedByUs) return;
      // Exponential backoff with jitter: 0.5s, 1s, 2s, 4s, capped at 8s.
      const delay = Math.min(500 * 2 ** this.attempt, 8000) + Math.random() * 250;
      this.attempt += 1;
      this.emit("status", `disconnected, retrying in ${(delay / 1000).toFixed(1)}s`);
      setTimeout(() => this.connect(), delay);
    });
  }

  close(): void {
    this.closedByUs = true;
    this.stopKeepalive();
    this.ws?.close();
  }

  /**
   * Keep the socket from going idle, and the offset from going stale.
   *
   * A refresh is a whole sampling round rather than a lone ping, so it reuses
   * the same estimator the initial sync uses instead of introducing a second,
   * weaker path. Seven small JSON messages every 45 seconds is nothing.
   */
  private startKeepalive(): void {
    this.stopKeepalive();
    this.keepaliveTimer = setInterval(() => {
      if (this.ws?.readyState !== WebSocket.OPEN) return;
      // Never interrupt a round already in flight.
      if (!this.syncedThisConnection) return;
      this.refreshOnly = true;
      this.beginOffsetSampling();
    }, KEEPALIVE_MS);
  }

  private stopKeepalive(): void {
    if (this.keepaliveTimer !== null) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  send(msg: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  createStation(name: string, vibe: string, trackId: string): void {
    this.desiredStation = name;
    // Same pre-sync rule as joinStation: never talk stations until the
    // clock offset is measured, so the reply is always schedulable.
    if (this.syncedThisConnection) {
      this.send({ type: "create-station", name, vibe, trackId });
    } else {
      this.pendingCreate = { name, vibe, trackId };
    }
  }

  joinStation(name: string): void {
    this.desiredStation = name;
    // Before offset sampling finishes (e.g. a share-link join right at
    // load), don't send yet — the post-sampling hook below sends exactly
    // one join once the clock is measured, so scheduling is always done
    // with a real offset.
    if (this.syncedThisConnection) this.send({ type: "join-station", name });
  }

  leaveStation(): void {
    this.desiredStation = null;
    this.send({ type: "leave-station" });
  }

  changeTrack(trackId: string): void {
    this.send({ type: "change-track", trackId });
  }

  /**
   * Set what this listener is called, now and on every future reconnect.
   *
   * Sent without waiting for the clock sync: a name is not a scheduling
   * decision, and the roster should be right from the first frame.
   */
  setName(name: string): void {
    this.listenerName = name;
    this.send({ type: "set-name", name });
  }

  /**
   * Tell the server how long the track we just decoded runs.
   *
   * The server owns the move to the next track — every listener has to land
   * on the same one at the same instant — but it cannot know a file's length
   * without parsing media. We already decoded it, so we say. The server takes
   * the first report per track and ignores the rest.
   */
  reportTrackDuration(trackId: string, durationMs: number): void {
    this.send({ type: "track-duration", trackId, durationMs });
  }

  // -- clock offset sampling ------------------------------------------------

  private beginOffsetSampling(): void {
    this.samples = [];
    this.sendPing();
  }

  private sendPing(): void {
    this.pingT0 = Date.now();
    this.send({ type: "ping", t0: this.pingT0 });
  }

  private handlePong(t0: number, serverNowMs: number): void {
    // (t0, serverNow, t1) → one NTP-style sample; math lives in lib/sync/clock.
    this.samples.push(sampleOffset(t0, serverNowMs, Date.now()));
    if (this.samples.length < PING_COUNT) {
      // Space pings out a touch so they don't all share one congested burst.
      setTimeout(() => this.sendPing(), 30);
      return;
    }
    // All samples in: trust the minimum-RTT one (see estimateOffset docs).
    this.offsetMs = estimateOffset(this.samples);
    this.bestRttMs = Math.min(...this.samples.map((s) => s.rttMs));
    this.syncedThisConnection = true;
    this.emit("synced", { offsetMs: this.offsetMs, rttMs: this.bestRttMs });

    // A periodic refresh ends here: the offset is updated and the socket has
    // just carried traffic, which is the whole point. Rejoining or flushing a
    // create belongs to a connection's FIRST sync only.
    if (this.refreshOnly) {
      this.refreshOnly = false;
      return;
    }

    // Flush a create that arrived while we were still sampling.
    if (this.pendingCreate) {
      this.send({ type: "create-station", ...this.pendingCreate });
      this.pendingCreate = null;
      return;
    }
    // If we were in a station before this (re)connection, rejoin it now.
    // The server answers with fresh station-state carrying the ORIGINAL
    // startedAtServerMs, so the player reschedules at the station's current
    // position — the track resumes where the station is, never from zero.
    if (this.desiredStation) {
      this.emit("status", "resyncing into station…");
      this.send({ type: "join-station", name: this.desiredStation });
    }
  }

  // -- message dispatch -----------------------------------------------------

  private handleMessage(raw: string): void {
    let msg: any;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    switch (msg.type) {
      case "pong":
        this.handlePong(msg.t0, msg.serverNow);
        break;
      case "hello":
        this.clientId = msg.clientId;
        this.catalog = msg.catalog;
        this.stations = msg.stations;
        this.emit("hello", msg);
        break;
      case "stations":
        this.stations = msg.stations;
        this.emit("stations", msg.stations);
        break;
      case "station-state":
      case "track-change":
        this.emit("station-state", msg);
        break;
      case "member-joined":
        this.emit("member-joined", msg);
        break;
      case "member-left":
        this.emit("member-left", msg);
        break;
      case "roster":
        this.emit("roster", msg);
        break;
      case "error":
        this.emit("error", msg);
        break;
    }
  }
}
