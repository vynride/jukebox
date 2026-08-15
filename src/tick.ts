/**
 * The detent click: a very short mechanical tick, synthesized so it needs no
 * asset and never has to be fetched. Meant for a row of options under the
 * pointer — think a rotary switch's stops or the tumbler in a station
 * split-flap board, not a UI beep.
 *
 * Two layers, both over in about 20 ms:
 *   - a band-passed noise burst (the actual "click"),
 *   - a tiny pitch-dropping thump underneath it (the weight that makes it feel
 *     like something moved).
 * A little random detune per tick keeps a fast sweep from sounding like one
 * sample on repeat.
 */

/** Minimum gap between ticks: sweeping fast reads as a purr, not a buzz. */
export const TICK_GAP_MS = 40;

/** Pure throttle rule, kept separate so it can be tested. */
export function tickAllowed(lastAtMs: number, nowMs: number, gapMs = TICK_GAP_MS): boolean {
  return nowMs - lastAtMs >= gapMs;
}

export class Tick {
  private lastAt = -Infinity;
  private noise: AudioBuffer | null = null;

  /**
   * @param getContext supplies the app's AudioContext (already unlocked by
   * the tap that opened whatever is ticking). Returns null to stay silent.
   */
  constructor(private readonly getContext: () => AudioContext | null) {}

  play(): void {
    const now = performance.now();
    if (!tickAllowed(this.lastAt, now)) return;
    const ctx = this.getContext();
    // Not a user gesture here (hover), so never try to resume — just skip.
    if (!ctx || ctx.state !== "running") return;
    this.lastAt = now;

    const t0 = ctx.currentTime;
    const detune = 1 + (Math.random() - 0.5) * 0.16; // ±8 %

    const out = ctx.createGain();
    out.gain.value = 0.16;
    out.connect(ctx.destination);

    // click: band-passed noise, gone in ~12 ms
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 3200 * detune;
    bp.Q.value = 1.1;
    const clickEnv = ctx.createGain();
    clickEnv.gain.setValueAtTime(1, t0);
    clickEnv.gain.exponentialRampToValueAtTime(0.001, t0 + 0.012);
    src.connect(bp).connect(clickEnv).connect(out);
    src.start(t0);
    src.stop(t0 + 0.02);

    // thump: a sine that drops an octave in 15 ms, quieter, gone in ~25 ms
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(190 * detune, t0);
    osc.frequency.exponentialRampToValueAtTime(95 * detune, t0 + 0.015);
    const thumpEnv = ctx.createGain();
    thumpEnv.gain.setValueAtTime(0.5, t0);
    thumpEnv.gain.exponentialRampToValueAtTime(0.001, t0 + 0.025);
    osc.connect(thumpEnv).connect(out);
    osc.start(t0);
    osc.stop(t0 + 0.03);

    osc.onended = () => out.disconnect();
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noise && this.noise.sampleRate === ctx.sampleRate) return this.noise;
    const length = Math.ceil(ctx.sampleRate * 0.02);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buf;
    return buf;
  }
}
