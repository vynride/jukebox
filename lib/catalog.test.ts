import { describe, expect, it } from "vitest";
import { nextTrackId, preferCassettes, randomTrackId, RANDOM_TRACK_ID, titleFromFilename } from "./catalog";

const committed = (id: string) => ({ id, kind: "committed" as const });
const cassette = (id: string) => ({ id, kind: "cassette" as const });

describe("preferCassettes", () => {
  it("returns only your own music once media/ has anything in it", () => {
    const tracks = [committed("loop-a"), cassette("mine-1"), committed("loop-b"), cassette("mine-2")];
    expect(preferCassettes(tracks).map((t) => t.id)).toEqual(["mine-1", "mine-2"]);
  });

  it("falls back to the committed loops when media/ is empty", () => {
    const tracks = [committed("loop-a"), committed("loop-b")];
    expect(preferCassettes(tracks).map((t) => t.id)).toEqual(["loop-a", "loop-b"]);
  });

  it("is empty only when there is nothing at all", () => {
    expect(preferCassettes([])).toEqual([]);
  });

  it("does not mutate the catalog it was given", () => {
    const tracks = [committed("loop-a"), cassette("mine-1")];
    preferCassettes(tracks);
    expect(tracks.map((t) => t.id)).toEqual(["loop-a", "mine-1"]);
  });
});

describe("randomTrackId", () => {
  it("picks the track the roll lands on", () => {
    const tracks = [cassette("a"), cassette("b"), cassette("c")];
    expect(randomTrackId(tracks, () => 0)).toBe("a");
    expect(randomTrackId(tracks, () => 0.5)).toBe("b");
    expect(randomTrackId(tracks, () => 0.99)).toBe("c");
  });

  it("stays in range even if the roll returns 1", () => {
    const tracks = [cassette("a"), cassette("b")];
    expect(randomTrackId(tracks, () => 1)).toBe("b");
  });

  it("returns an empty id for an empty catalog, rather than throwing", () => {
    expect(randomTrackId([], () => 0)).toBe("");
  });
});

describe("RANDOM_TRACK_ID", () => {
  it("is a sentinel no real track can collide with", () => {
    // Real ids come from filenames, which cannot contain the leading marker.
    expect(RANDOM_TRACK_ID.startsWith("__")).toBe(true);
    expect(randomTrackId([{ id: RANDOM_TRACK_ID, kind: "cassette" }], () => 0)).toBe(RANDOM_TRACK_ID);
  });
});

describe("nextTrackId", () => {
  it("never hands back the track that just finished", () => {
    const tracks = [cassette("a"), cassette("b"), cassette("c")];
    for (const roll of [0, 0.34, 0.5, 0.9, 0.99]) {
      expect(nextTrackId(tracks, "b", () => roll)).not.toBe("b");
    }
  });

  it("draws from the remaining tracks in order", () => {
    const tracks = [cassette("a"), cassette("b"), cassette("c")];
    // with "a" excluded the pool is [b, c]
    expect(nextTrackId(tracks, "a", () => 0)).toBe("b");
    expect(nextTrackId(tracks, "a", () => 0.99)).toBe("c");
  });

  it("stays on the only track there is, rather than returning nothing", () => {
    expect(nextTrackId([cassette("solo")], "solo", () => 0)).toBe("solo");
  });

  it("still picks when the current track is not in the catalog", () => {
    const tracks = [cassette("a"), cassette("b")];
    expect(["a", "b"]).toContain(nextTrackId(tracks, "gone", () => 0.5));
  });

  it("returns an empty id for an empty catalog", () => {
    expect(nextTrackId([], "anything", () => 0)).toBe("");
  });
});

describe("titleFromFilename", () => {
  it("shows 'Artist - Title' files as artist and title, case kept", () => {
    expect(titleFromFilename("Elvis Presley - Can't Help Falling in Love.m4a")).toBe(
      "Elvis Presley — Can't Help Falling in Love"
    );
    expect(titleFromFilename("The Local Train - Choo Lo.m4a")).toBe("The Local Train — Choo Lo");
  });

  it("keeps parenthetical detail on the title side", () => {
    expect(titleFromFilename("Prateek Kuhad - Kasoor (Acoustic).m4a")).toBe("Prateek Kuhad — Kasoor (Acoustic)");
  });

  it("title-cases the committed kebab-case loops", () => {
    expect(titleFromFilename("harmonium-drift.mp3")).toBe("Harmonium Drift");
    expect(titleFromFilename("bombay-90s-groove.mp3")).toBe("Bombay 90s Groove");
  });

  it("turns underscores into spaces and leaves a hand-cased name alone", () => {
    expect(titleFromFilename("Tum_Jab_Paas.m4a")).toBe("Tum Jab Paas");
    expect(titleFromFilename("Ud-daa Punjab.m4a")).toBe("Ud-daa Punjab");
  });

  it("only strips the last extension", () => {
    expect(titleFromFilename("Amit Trivedi - Nayan Tarse (Dev.D).m4a")).toBe("Amit Trivedi — Nayan Tarse (Dev.D)");
  });
});
