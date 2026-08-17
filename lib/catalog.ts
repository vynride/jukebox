/**
 * Which tracks a station may play, and which one it starts on.
 *
 * Two rules, kept here as pure functions so both the server and the tests can
 * use them without a filesystem:
 *
 *   1. Your own music wins. The moment media/ holds one playable file, the
 *      committed loops step out of the catalog entirely. They exist so a
 *      fresh clone has something to play, not to compete with your library.
 *   2. A station starts somewhere random in whatever catalog that leaves.
 */

/**
 * Track id meaning "do not pin me, roll for it". It is deliberately not a
 * legal scanned id — those come from filenames, which never produce this —
 * so the ordinary "unknown id falls back to random" path handles it.
 */
export const RANDOM_TRACK_ID = "__random__";

export interface TrackLike {
  id: string;
  kind: "committed" | "cassette";
}

/**
 * The catalog a station may draw from: your cassettes if you have dropped any
 * into media/, otherwise the committed loops.
 */
export function preferCassettes<T extends TrackLike>(tracks: readonly T[]): T[] {
  const cassettes = tracks.filter((t) => t.kind === "cassette");
  return cassettes.length > 0 ? cassettes : [...tracks];
}

/**
 * A random track id from the catalog, or "" when there is nothing to play.
 *
 * `random` is injectable so the choice can be asserted in tests; the default
 * is the ordinary generator. The index is clamped because an injected roll of
 * exactly 1 would otherwise land one past the end.
 */
export function randomTrackId(tracks: readonly TrackLike[], random: () => number = Math.random): string {
  if (tracks.length === 0) return "";
  const index = Math.min(tracks.length - 1, Math.floor(random() * tracks.length));
  return tracks[index]!.id;
}

/**
 * What a station moves to when its track finishes: another one at random,
 * never the one that just played.
 *
 * With a single-track catalog there is nothing to move to, so the station
 * stays where it is and keeps looping — better than a jarring restart.
 */
export function nextTrackId(
  tracks: readonly TrackLike[],
  currentId: string,
  random: () => number = Math.random
): string {
  if (tracks.length === 0) return "";
  const others = tracks.filter((t) => t.id !== currentId);
  if (others.length === 0) return currentId;
  return randomTrackId(others, random);
}

/**
 * The title a track shows, derived from its filename (there is no tag parser
 * on the server, on purpose).
 *
 *   - `Artist - Title.m4a`  → "Artist — Title": the media/ convention. Case
 *     is kept as written, so "Can't" stays "Can't"; underscores become spaces.
 *   - `harmonium-drift.mp3` → "Harmonium Drift": the committed loops are
 *     kebab-case, so hyphens become spaces and words are capitalised. Only a
 *     name with no capitals at all is treated this way — a file someone
 *     named by hand is shown the way they wrote it.
 */
export function titleFromFilename(file: string): string {
  const base = file
    .replace(/\.[^.]+$/, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/ - /.test(base)) return base.replace(/ - /g, " — ");
  if (!/[A-Z]/.test(base)) {
    return base.replace(/-+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return base;
}
