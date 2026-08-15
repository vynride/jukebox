/**
 * A small least-recently-used cache, sized in entries.
 *
 * It exists because decoded audio is enormous. `decodeAudioData` expands a
 * file into float32 PCM, so one four-minute stereo track at 48 kHz occupies
 * roughly 92 MB of memory — 240 × 48000 × 2 channels × 4 bytes. The app was
 * built around loops a few seconds long, where holding every one forever cost
 * nothing; a listener working through an evening of full songs would other-
 * wise accumulate a gigabyte without ever being told why the tab got heavy.
 *
 * The entry currently on the deck is protected, because evicting the map
 * entry for a playing track would not free anything anyway (the AudioBufferS-
 * ourceNode still references the buffer) and would force a re-decode the
 * moment anyone rejoined it.
 */
export class TrackCache<T> {
  private readonly entries = new Map<string, T>();
  private readonly max: number;
  private protectedKey: string | null = null;

  constructor(max: number) {
    // A cache that can hold nothing would re-decode on every single play.
    this.max = Math.max(1, Math.floor(max));
  }

  /** Read, counting the read as a use so a replayed track stops being stale. */
  get(key: string): T | undefined {
    const value = this.entries.get(key);
    if (value === undefined) return undefined;
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  set(key: string, value: T): void {
    this.entries.delete(key); // re-insert so Map order is recency order
    this.entries.set(key, value);
    this.evict();
  }

  /** Mark the key that must survive eviction — the track on the deck. */
  protect(key: string | null): void {
    this.protectedKey = key;
  }

  /** Insertion order is recency order: oldest first. Exposed for tests. */
  keys(): string[] {
    return [...this.entries.keys()];
  }

  private evict(): void {
    while (this.entries.size > this.max) {
      let victim: string | null = null;
      for (const key of this.entries.keys()) {
        if (key !== this.protectedKey) {
          victim = key;
          break;
        }
      }
      // Everything left is protected: over budget by one is the right answer.
      if (victim === null) return;
      this.entries.delete(victim);
    }
  }
}
