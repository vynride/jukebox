/**
 * Themed dropdown: a `<select>` progressively enhanced into a listbox that
 * can actually be styled and heard.
 *
 * The native popup can't take the site's type or paper, and its options fire
 * no hover events, so the real `<select>` is kept in the DOM (visually hidden,
 * still the form's value — `select.value` keeps working and `change` still
 * fires) and a button + `role="listbox"` are drawn in front of it. Options
 * are re-read from the select whenever its children change, so filling it
 * later (the track catalog arrives over the socket) needs no extra wiring.
 *
 * Every row the pointer or the arrow keys land on plays one detent tick.
 */
import { nextIndex } from "./dropdown-model";
import type { Tick } from "./tick";

/** Handle back to the enhanced control, for value changes made in code. */
export interface Dropdown {
  /** Repaint the trigger after something set `select.value` programmatically. */
  sync(): void;
}

export function enhanceSelect(select: HTMLSelectElement, tick: Tick): Dropdown {
  const root = document.createElement("div");
  root.className = "dd";

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "dd-trigger";
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  const labelledBy = select.getAttribute("aria-labelledby");
  if (labelledBy) trigger.setAttribute("aria-labelledby", labelledBy);
  // The value is drawn in its own span so it can be clipped to one line with
  // an ellipsis: text-overflow needs a block, and the button is a flex row
  // (label + chevron).
  const label = document.createElement("span");
  label.className = "dd-label";
  trigger.append(label);

  const list = document.createElement("ul");
  // `overlay` is the page's one panel material — the list floats above the
  // panels, so it is the same glass, not a second kind of it.
  list.className = "dd-list overlay";
  list.setAttribute("role", "listbox");
  list.tabIndex = -1;
  list.hidden = true;
  const listId = `${select.id || "dd"}-list`;
  list.id = listId;
  trigger.setAttribute("aria-controls", listId);

  select.classList.add("dd-native");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  select.before(root);
  root.append(trigger, list);

  let rows: HTMLLIElement[] = [];
  let active = -1;

  function paintTrigger(): void {
    const opt = select.selectedOptions[0];
    const text = opt ? (opt.textContent ?? "") : "—";
    label.textContent = text;
    // long titles are clipped on the trigger; hovering gives the whole thing
    trigger.title = text;
  }

  function render(): void {
    rows = Array.from(select.options, (opt, i) => {
      const li = document.createElement("li");
      li.className = "dd-option";
      li.setAttribute("role", "option");
      li.id = `${listId}-${i}`;
      li.dataset.value = opt.value;
      li.textContent = opt.textContent;
      li.title = opt.textContent ?? ""; // rows clip too; hover reads the rest
      li.setAttribute("aria-selected", String(opt.selected));
      // pointerenter (not bubbling) so a row ticks once as it is entered, and
      // a fast sweep ticks per row rather than per pixel
      li.addEventListener("pointerenter", () => setActive(i, true));
      li.addEventListener("click", () => choose(i));
      return li;
    });
    list.replaceChildren(...rows);
    paintTrigger();
  }

  function setActive(i: number, sound: boolean): void {
    if (i === active) return;
    rows[active]?.classList.remove("is-active");
    active = i;
    const row = rows[i];
    if (!row) {
      list.removeAttribute("aria-activedescendant");
      return;
    }
    row.classList.add("is-active");
    list.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView({ block: "nearest" });
    if (sound) tick.play();
  }

  function open(): void {
    if (!list.hidden) return;
    render();
    list.hidden = false;
    root.dataset.open = "";
    trigger.setAttribute("aria-expanded", "true");
    setActive(select.selectedIndex, false);
    list.focus({ preventScroll: true });
    document.addEventListener("pointerdown", onOutside, true);
  }

  function close(refocus: boolean): void {
    if (list.hidden) return;
    list.hidden = true;
    delete root.dataset.open;
    trigger.setAttribute("aria-expanded", "false");
    setActive(-1, false);
    document.removeEventListener("pointerdown", onOutside, true);
    if (refocus) trigger.focus({ preventScroll: true });
  }

  function choose(i: number): void {
    if (i < 0 || i >= select.options.length) return;
    const changed = select.selectedIndex !== i;
    select.selectedIndex = i;
    paintTrigger();
    tick.play(); // the detent seating: one more tick as the choice lands
    close(true);
    if (changed) select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function onOutside(ev: PointerEvent): void {
    if (!root.contains(ev.target as Node)) close(false);
  }

  trigger.addEventListener("click", () => (list.hidden ? open() : close(true)));

  trigger.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp" || ev.key === " ") {
      ev.preventDefault();
      open();
    }
  });

  list.addEventListener("keydown", (ev) => {
    const moved = nextIndex(active, ev.key, rows.length);
    if (moved !== null) {
      ev.preventDefault();
      setActive(moved, true);
      return;
    }
    switch (ev.key) {
      case "Enter":
      case " ":
        ev.preventDefault();
        choose(active);
        break;
      case "Escape":
        ev.preventDefault();
        close(true);
        break;
      case "Tab":
        close(false); // let focus move on naturally
        break;
    }
  });

  // Focus leaving the whole control (tab away, click elsewhere) closes it.
  root.addEventListener("focusout", (ev) => {
    if (!root.contains(ev.relatedTarget as Node | null)) close(false);
  });

  // The select is filled/refilled by the app; mirror it whenever that happens.
  new MutationObserver(() => {
    if (list.hidden) paintTrigger();
    else render();
  }).observe(select, { childList: true });

  render();

  return { sync: paintTrigger };
}
