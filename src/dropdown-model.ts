/**
 * Keyboard model for the themed dropdown: which row a key moves the
 * highlight to. Pure, so it can be tested without a DOM.
 *
 * `active` is -1 when no row is highlighted yet (the list just opened via
 * the keyboard). Returns null for keys the list does not handle.
 */
export function nextIndex(active: number, key: string, count: number): number | null {
  if (count === 0) return null;
  const last = count - 1;
  switch (key) {
    case "ArrowDown":
      return active < 0 ? 0 : Math.min(active + 1, last);
    case "ArrowUp":
      return active < 0 ? last : Math.max(active - 1, 0);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}
