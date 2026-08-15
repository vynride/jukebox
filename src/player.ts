/**
 * Web Audio playback, scheduled — never `.play()`-on-message-receipt.
 *
 * Every start position is derived from the station's server-broadcast
 * `startedAtServerMs` timestamp plus the measured clock offset. Two clients
 * with wildly different wall clocks land on the same sample this way.
 */
import { elapsedAt, loopPosition } from "../lib/sync/clock";
import { TrackCache } from "./track-cache";
import type { StationStateMsg } from "./net";

/** Small scheduling lead so `source.start()` always targets the future. */
const LEAD_S = 0.25;

/**
 * How many decoded tracks to keep. Decoded audio is float32 PCM, so a
 * four-minute stereo track is roughly 92 MB — three is a couple of hundred
 * megabytes at worst, and still spares a re-decode when someone hops back to
 * the station they just left.
 */
const DECODED_TRACK_LIMIT = 3;

export class Player {
  private ctx: AudioContext | null = null;
  /** Decoded audio, capped — see DECODED_TRACK_LIMIT. */
  private buffers = new TrackCache<AudioBuffer>(DECODED_TRACK_LIMIT);
  private source: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;

  /** What is currently scheduled, kept for the position readout. */
  private current: { state: StationStateMsg; durationMs: number } | null = null;

  /** Bumped on every playStation call; stale async completions bail out. */
  private generation = 0;

  /**
   * The context if one already exists, else null. Never creates one, so UI
   * sound (a hover tick) can ask for it without tripping the autoplay policy.
   */
  context(): AudioContext | null {
    return this.ctx;
  }

  /** Must be called from a user gesture (browser autoplay policy). */
  ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0.9;
      this.gain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  private async loadBuffer(src: string): Promise<AudioBuffer> {
    const cached = this.buffers.get(src);
    if (cached) return cached;
    // This fetch is intercepted by public/sw.js, which serves audio from the
    // Cache API once it has been heard once — replay works offline.
    const res = await fetch(src);
    if (!res.ok) throw new Error(`could not fetch ${src}: ${res.status}`);
    const buf = await this.ensureContext().decodeAudioData(await res.arrayBuffer());
    this.buffers.set(src, buf);
    return buf;
  }

  /**
   * Schedule playback of the station's track at the station's position.
   *
   * `serverNow()` is the local clock corrected by the measured offset, so
   * the start position comes from the station's broadcast timestamp
   * corrected by measured clock offset — the same expression on every
   * client, which is what keeps them in lockstep.
   */
  async playStation(state: StationStateMsg, src: string, serverNow: () => number): Promise<void> {
    const ctx = this.ensureContext();
    const generation = ++this.generation;
    const buffer = await this.loadBuffer(src);
    // A newer station-state may have arrived while we were decoding — if so,
    // that call owns the deck now and this one must not touch it.
    if (generation !== this.generation) return;
    // Whatever is on the deck outlives eviction: dropping it would not free
    // the memory (the source node still holds it) and would only cost a
    // re-decode if anyone came back to this station.
    this.buffers.protect(src);
    const durationMs = buffer.duration * 1000;

    this.stop();

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true; // stations loop their track seamlessly

    const startAt = ctx.currentTime + LEAD_S;
    // Position the station will be at when `startAt` arrives: elapsed time
    // since the broadcast startedAtServerMs, measured on the SERVER clock
    // (local now + offset), plus the scheduling lead we are about to wait.
    const elapsedMs = elapsedAt(state.startedAtServerMs, serverNow() + LEAD_S * 1000);
    const offsetIntoLoopS = loopPosition(elapsedMs, durationMs) / 1000;

    // Scheduled start with an explicit offset into the buffer — a late
    // joiner starts mid-track at the station's true elapsed position,
    // NOT from zero.
    source.connect(this.gain!);
    source.start(startAt, offsetIntoLoopS);

    this.source = source;
    this.current = { state, durationMs };
  }

  stop(): void {
    if (this.source) {
      try {
        this.source.stop();
      } catch {
        /* already stopped */
      }
      this.source.disconnect();
      this.source = null;
    }
    this.current = null;
  }

  /** Current position inside the loop (ms), derived from the corrected clock. */
  positionMs(serverNow: () => number): number | null {
    if (!this.current) return null;
    const elapsed = elapsedAt(this.current.state.startedAtServerMs, serverNow());
    return loopPosition(elapsed, this.current.durationMs);
  }

  durationMs(): number | null {
    return this.current?.durationMs ?? null;
  }
}
