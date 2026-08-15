import { describe, expect, it } from "vitest";
import { TrackCache } from "./track-cache";

describe("TrackCache", () => {
  it("hands back what it was given", () => {
    const cache = new TrackCache<string>(3);
    cache.set("a", "A");
    expect(cache.get("a")).toBe("A");
    expect(cache.get("missing")).toBeUndefined();
  });

  it("drops the least recently used entry once it is full", () => {
    const cache = new TrackCache<string>(2);
    cache.set("a", "A");
    cache.set("b", "B");
    cache.set("c", "C");
    expect(cache.keys()).toEqual(["b", "c"]);
    expect(cache.get("a")).toBeUndefined();
  });

  it("counts a read as a use, so a replayed track survives", () => {
    const cache = new TrackCache<string>(2);
    cache.set("a", "A");
    cache.set("b", "B");
    cache.get("a"); // "a" is now the most recent, "b" the stalest
    cache.set("c", "C");
    expect(cache.keys()).toEqual(["a", "c"]);
  });

  it("never evicts the protected key, however stale it is", () => {
    const cache = new TrackCache<string>(2);
    cache.set("playing", "P");
    cache.protect("playing");
    cache.set("b", "B");
    cache.set("c", "C");
    cache.set("d", "D");
    expect(cache.keys()).toContain("playing");
    expect(cache.keys()).toHaveLength(2);
  });

  it("lets a previously protected key be evicted once it is released", () => {
    const cache = new TrackCache<string>(2);
    cache.set("was-playing", "P");
    cache.protect("was-playing");
    cache.set("b", "B");
    cache.protect(null);
    cache.set("c", "C");
    expect(cache.keys()).toEqual(["b", "c"]);
  });

  it("refreshes a value without growing on a repeat set", () => {
    const cache = new TrackCache<string>(2);
    cache.set("a", "A");
    cache.set("a", "A2");
    expect(cache.keys()).toEqual(["a"]);
    expect(cache.get("a")).toBe("A2");
  });

  it("keeps at least one entry even if asked for a nonsense size", () => {
    const cache = new TrackCache<string>(0);
    cache.set("a", "A");
    expect(cache.get("a")).toBe("A");
  });
});
