import { describe, expect, it } from "vitest";
import { elapsedAt, estimateOffset, loopPosition, sampleOffset } from "./clock";

describe("sampleOffset", () => {
  it("computes rtt and the NTP midpoint offset from one ping/pong", () => {
    // ping left at local 1000, server answered at server-clock 5030,
    // pong landed at local 1060 → rtt 60ms, server ≈ 5060 at local 1060.
    const s = sampleOffset(1000, 5030, 1060);
    expect(s.rttMs).toBe(60);
    expect(s.offsetMs).toBe(5030 + 30 - 1060); // = 4000
  });
});

describe("estimateOffset", () => {
  it("picks the offset from the minimum-RTT sample (least queueing noise)", () => {
    const samples = [
      { rttMs: 90, offsetMs: 4025 },
      { rttMs: 12, offsetMs: 4001 }, // cleanest round trip → trusted
      { rttMs: 240, offsetMs: 3950 }
    ];
    expect(estimateOffset(samples)).toBe(4001);
  });

  it("throws when there are no samples to estimate from", () => {
    expect(() => estimateOffset([])).toThrow();
  });
});

describe("elapsedAt", () => {
  it("is the plain difference between now and the station start time", () => {
    expect(elapsedAt(10_000, 14_500)).toBe(4500);
  });

  it("never goes negative when the start timestamp is in the near future", () => {
    // scheduling jitter can hand us a startedAt a few ms ahead of "now"
    expect(elapsedAt(10_000, 9_990)).toBe(0);
  });

  it("mid-track join: a late joiner lands at a NON-ZERO elapsed position", () => {
    // The station's track started at server time 1_000_000. A new client
    // joins 43.2 seconds later. Its own wall clock is skewed 4s behind the
    // server, so it must correct with the measured offset first.
    const startedAtServerMs = 1_000_000;
    const serverNowMs = 1_043_200; // true server time at the moment of join
    const clientLocalNowMs = serverNowMs - 4000; // client clock runs behind

    // Offset measured via ping/pong sampling, exactly as the live client does.
    const offset = estimateOffset([
      sampleOffset(clientLocalNowMs - 300, serverNowMs - 285, clientLocalNowMs - 270),
      sampleOffset(clientLocalNowMs - 200, serverNowMs - 190, clientLocalNowMs - 180), // min RTT
      sampleOffset(clientLocalNowMs - 100, serverNowMs - 60, clientLocalNowMs - 40)
    ]);

    // Local clock corrected onto the server clock, then compared against
    // the broadcast start timestamp — the exact expression the player uses.
    const elapsed = elapsedAt(startedAtServerMs, clientLocalNowMs + offset);

    expect(elapsed).toBeGreaterThan(0); // the point of the test: NOT from zero
    expect(elapsed).toBe(43_200); // and at the station's true position
  });
});

describe("loopPosition", () => {
  it("wraps elapsed time into the looping track's duration", () => {
    // 100s into a station playing a 30s loop → 10s into the current pass
    expect(loopPosition(100_000, 30_000)).toBe(10_000);
  });

  it("is the raw elapsed value during the first pass of the loop", () => {
    expect(loopPosition(12_000, 30_000)).toBe(12_000);
  });

  it("returns 0 for a zero/invalid duration instead of dividing by zero", () => {
    expect(loopPosition(5000, 0)).toBe(0);
  });
});
