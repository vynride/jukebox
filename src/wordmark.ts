/**
 * The wordmark, split into letters so it can settle like a departure board.
 *
 * Anton was picked for "destination-board energy" (see src/style.css), so the
 * gesture on hover is the one a board makes: each flap drops and seats, left
 * to right. The split is per-letter because that ripple cannot be expressed
 * on a single text node.
 *
 * Spaces are rendered but carry no stagger index, so the wave crosses a word
 * gap at the same rate it crosses letters rather than stalling in the middle.
 */

export interface Letter {
  char: string;
  /** Position in the ripple, or null for a space (no flap, no delay slot). */
  index: number | null;
}

/** Pure: the per-letter data behind the ripple, spaces kept but unnumbered. */
export function letters(text: string): Letter[] {
  let index = 0;
  return Array.from(text, (char) =>
    char === " " ? { char, index: null } : { char, index: index++ }
  );
}

/**
 * Replace the element's text with one span per letter.
 *
 * The accessible name is pinned with aria-label first and the spans are
 * hidden from assistive tech, so the heading is still announced as a phrase
 * and never spelled out letter by letter.
 */
export function splitWordmark(el: HTMLElement): void {
  const text = el.textContent ?? "";
  if (!text.trim()) return;
  el.setAttribute("aria-label", text);
  el.replaceChildren(
    ...letters(text).map(({ char, index }) => {
      const span = document.createElement("span");
      span.setAttribute("aria-hidden", "true");
      span.textContent = char;
      if (index === null) {
        span.className = "wordmark-space";
      } else {
        span.className = "wordmark-letter";
        span.style.setProperty("--l", String(index));
      }
      return span;
    })
  );
}
