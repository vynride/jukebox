import { describe, expect, it } from "vitest";
import { nextIndex } from "./dropdown-model";
import { tickAllowed } from "./tick";
import { letters } from "./wordmark";

describe("nextIndex", () => {
  it("steps down and up, clamping at the ends", () => {
    expect(nextIndex(0, "ArrowDown", 3)).toBe(1);
    expect(nextIndex(2, "ArrowDown", 3)).toBe(2);
    expect(nextIndex(1, "ArrowUp", 3)).toBe(0);
    expect(nextIndex(0, "ArrowUp", 3)).toBe(0);
  });

  it("jumps to the ends with Home and End", () => {
    expect(nextIndex(1, "Home", 3)).toBe(0);
    expect(nextIndex(1, "End", 3)).toBe(2);
  });

  it("starts from the first row when nothing is active", () => {
    expect(nextIndex(-1, "ArrowDown", 3)).toBe(0);
    expect(nextIndex(-1, "ArrowUp", 3)).toBe(2);
  });

  it("returns null for keys it does not handle, and on an empty list", () => {
    expect(nextIndex(0, "Enter", 3)).toBeNull();
    expect(nextIndex(0, "ArrowDown", 0)).toBeNull();
  });
});

describe("tickAllowed", () => {
  it("lets the first tick through and then throttles", () => {
    expect(tickAllowed(-Infinity, 1000, 40)).toBe(true);
    expect(tickAllowed(1000, 1020, 40)).toBe(false);
    expect(tickAllowed(1000, 1040, 40)).toBe(true);
  });
});

describe("letters", () => {
  it("numbers letters left to right so the ripple crosses in order", () => {
    expect(letters("ab")).toEqual([
      { char: "a", index: 0 },
      { char: "b", index: 1 }
    ]);
  });

  it("keeps spaces but gives them no stagger slot", () => {
    expect(letters("a b")).toEqual([
      { char: "a", index: 0 },
      { char: " ", index: null },
      { char: "b", index: 1 }
    ]);
  });

  it("is empty for an empty string", () => {
    expect(letters("")).toEqual([]);
  });
});
