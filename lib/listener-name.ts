/**
 * What a listener is called in the room.
 *
 * The server hands out ids like "c3" — fine as a key, useless as a roster.
 * A station full of "c1, c4, c7" reads worse than no roster at all, so every
 * listener gets a name in the app's own vocabulary the moment they arrive.
 * No prompt, no account: you are already called something, and you can change
 * it if you care.
 */

/** Longest name the roster will render before it starts crowding others out. */
export const NAME_MAX = 24;

/**
 * Names drawn from the same world as the stations: places you listen from on
 * the way out of a hometown. Duplicates across listeners are fine — the
 * client id is still the identity, this is only what people read.
 */
const NAMES = [
  "Window Seat",
  "Night Bus",
  "Platform 3",
  "Upper Berth",
  "Chai Stall",
  "Last Row",
  "Tapri Corner",
  "Side Lower",
  "Rain Window",
  "Highway Dhaba",
  "Hostel Roof",
  "Coach S7",
  "Waiting Room",
  "Ticket Line",
  "Terrace Light",
  "Bus Stand",
  "Late Train",
  "Back Bench",
  "Signal Stop",
  "Monsoon Porch"
] as const;

/**
 * A name for a listener who has not chosen one.
 *
 * `random` is injectable so the choice can be asserted in tests. The index is
 * clamped because an injected roll of exactly 1 would land past the end.
 */
export function generateName(random: () => number = Math.random): string {
  const index = Math.min(NAMES.length - 1, Math.floor(random() * NAMES.length));
  return NAMES[index]!;
}

/**
 * Make a typed name safe to render inline in the roster.
 *
 * Control characters are removed outright rather than turned into spaces — a
 * pasted NUL should vanish, not open a gap in the middle of a word. Every
 * other run of whitespace, newlines and tabs included, collapses to a single
 * space, because the roster is one line per person.
 *
 * Returns "" when nothing usable is left, so the caller can fall back to a
 * generated name rather than showing a blank chip.
 */
export function sanitizeName(raw: string): string {
  return raw
    // Whitespace first: newlines and tabs ARE control characters, so stripping
    // before this point deletes them and welds the words either side together.
    .replace(/\s+/g, " ") // the roster is one line per person
    // Whatever control characters remain are not whitespace (NUL, BEL): those
    // vanish rather than opening a gap mid-word.
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, NAME_MAX)
    .trim(); // a cut at the limit must not leave a dangling space
}
