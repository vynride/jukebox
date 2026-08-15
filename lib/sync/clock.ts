/**
 * Pure clock-synchronization math for Sur Adda.
 *
 * The server's clock is the single source of truth for every station's
 * timeline. Each client measures its own offset from the server clock
 * (NTP-style ping/pong sampling) and uses that offset to convert the
 * server-broadcast `startedAtServerMs` timestamp into a local playback
 * position. Nothing here touches the network or the DOM — these functions
 * are pure so they can be unit-tested exactly (see clock.test.ts).
 */

/** One ping/pong round trip's worth of measurement. */
export interface OffsetSample {
  /** Round-trip time of the ping/pong exchange, in ms. */
  rttMs: number;
  /** Estimated (serverClock − localClock) for this sample, in ms. */
  offsetMs: number;
}

/**
 * Turn one ping/pong exchange into an offset sample.
 *
 * @param t0        local clock when the ping was sent
 * @param serverNow server clock when the server answered the ping
 * @param t1        local clock when the pong arrived
 *
 * Classic NTP reasoning: the server stamped `serverNow` roughly halfway
 * through the round trip, so the server clock at local time `t1` reads
 * approximately `serverNow + rtt/2`. The offset is how far ahead the
 * server clock is of the local clock at that same instant.
 */
export function sampleOffset(t0: number, serverNow: number, t1: number): OffsetSample {
  const rttMs = t1 - t0;
  const offsetMs = serverNow + rttMs / 2 - t1;
  return { rttMs, offsetMs };
}

/**
 * Estimate the true clock offset from several ping/pong samples.
 *
 * We pick the sample with the *minimum round-trip time* rather than
 * averaging: a short round trip spent the least time sitting in network
 * and event-loop queues, so its "server stamped this halfway through"
 * assumption is closest to reality. Averaging would let one congested
 * sample smear the estimate.
 */
export function estimateOffset(samples: readonly OffsetSample[]): number {
  if (samples.length === 0) {
    throw new Error("estimateOffset needs at least one ping/pong sample");
  }
  let best = samples[0]!;
  for (const s of samples) {
    if (s.rttMs < best.rttMs) best = s;
  }
  return best.offsetMs;
}

/**
 * How far into its track a station is at time `now`, in ms.
 *
 * `startedAt` and `now` must be on the SAME clock — in practice both are
 * server-clock values: `startedAt` arrives in the station-state broadcast,
 * and callers pass `now = Date.now() + estimateOffset(samples)`, i.e. the
 * local clock corrected onto the server clock. A client that joins
 * mid-track gets a non-zero elapsed value here and starts playback from
 * that position, never from zero.
 */
export function elapsedAt(startedAt: number, now: number): number {
  return Math.max(0, now - startedAt);
}

/**
 * Where inside a looping track of `durationMs` the playhead sits after
 * `elapsedMs` of station time. Tracks loop seamlessly, so a station that
 * started 100s ago on a 30s loop is 10s into its fourth repetition.
 */
export function loopPosition(elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0) return 0;
  return elapsedAt(0, elapsedMs) % durationMs;
}
