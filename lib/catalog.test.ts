import { describe, expect, it } from "vitest";
import { preferCassettes, randomTrackId, RANDOM_TRACK_ID } from "./catalog";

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
