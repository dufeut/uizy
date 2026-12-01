/**
 * Drawer behaviour
 *
 * Keeps drawers, toggles and the overlay in sync, whoever changes a drawer's
 * `uizy-drawer--open` class (toggle, action, breakpoint reset or user code):
 *
 * - closed drawers are `inert`, so their links can't be focused off-screen
 * - toggles get `aria-controls`, `aria-expanded` and `uizy-toggle--active`
 * - overlay auto mode (`<uizy-overlay auto>` or `action("overlay", ({ set }) => set(null))`)
 *   shows the overlay while a temporary drawer is open; clicking it closes them
 * - Escape closes temporary drawers and returns focus to the toggle
 * - `<uizy-drawer autoclose>` closes after a link inside it is clicked (when temporary)
 *
 * A drawer is *temporary* (modal) when it was not declared `open`, or when the
 * viewport is below the configured breakpoint.
 */

import { getBreakpoint } from "./layout.ts";
import { $screen } from "./screen.ts";

const OPEN = "uizy-drawer--open";

export const TOGGLE_TARGETS: Record<string, string> = {
  left: "uizy-drawer:not([right]):not([mini])",
  right: "uizy-drawer[right]:not([mini])",
  "left-mini": "uizy-drawer:not([right])[mini]",
  "right-mini": "uizy-drawer[right][mini]",
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Drawers declared with `open` at init time */
const declaredOpen = new WeakSet<Element>();
/** Toggle that last opened each drawer (focus returns there on close) */
const openedBy = new WeakMap<Element, HTMLElement>();

let started = false;

/* ------------------------------------------------------------------ */
/* Queries                                                            */
/* ------------------------------------------------------------------ */

const drawers = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>("uizy-drawer"));

export const isOpen = (el: Element): boolean => el.classList.contains(OPEN);

/** Below the layout breakpoint, matching the CSS `d-{bp}-*` utilities (min-width: bp). */
export const isBelowBreakpoint = (): boolean => {
  const bp = getBreakpoint();
  return bp.width > 0 && window.innerWidth < bp.width;
};

export const isTemporary = (el: Element): boolean =>
  !declaredOpen.has(el) || isBelowBreakpoint();

export function targetOf(toggle: Element): HTMLElement | null {
  for (const [attr, selector] of Object.entries(TOGGLE_TARGETS)) {
    if (toggle.hasAttribute(attr)) {
      return document.querySelector<HTMLElement>(selector);
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* State sync                                                         */
/* ------------------------------------------------------------------ */

let idCounter = 0;

function syncToggles(): void {
  document.querySelectorAll<HTMLElement>("uizy-toggle").forEach((toggle) => {
    const drawer = targetOf(toggle);
    if (!drawer) return;
    if (!drawer.id) drawer.id = `uizy-drawer-${++idCounter}`;
    const open = isOpen(drawer);
    toggle.setAttribute("aria-controls", drawer.id);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.classList.toggle("uizy-toggle--active", open);
  });
}

function syncOverlay(): void {
  const modal = drawers().some((d) => isOpen(d) && isTemporary(d));
  document
    .querySelectorAll<HTMLElement>("uizy-overlay[auto]")
    .forEach((overlay) => {
      overlay.style.display = modal ? "block" : "none";
    });
}

/** Re-apply inert / aria / overlay state from the drawers' classes. */
export function sync(): void {
  for (const drawer of drawers()) drawer.inert = !isOpen(drawer);
  syncToggles();
  syncOverlay();
}

/* ------------------------------------------------------------------ */
/* Open / close                                                       */
/* ------------------------------------------------------------------ */

/**
 * Called by <uizy-toggle> after it toggled a drawer: remembers the toggle and,
 * for a temporary drawer, moves focus into it.
 */
export function afterToggle(toggle: HTMLElement, drawer: HTMLElement): void {
  sync();
  if (!isOpen(drawer)) return;
  openedBy.set(drawer, toggle);
  if (isTemporary(drawer)) {
    drawer.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
  }
}

function close(drawer: HTMLElement, restoreFocus = true): void {
  const hadFocus = restoreFocus && drawer.contains(document.activeElement);
  drawer.classList.remove(OPEN);
  sync();
  if (hadFocus) {
    const toggle =
      openedBy.get(drawer) ??
      Array.from(document.querySelectorAll<HTMLElement>("uizy-toggle")).find(
        (t) => targetOf(t) === drawer
      );
    toggle?.focus({ preventScroll: true });
  }
}

const closeTemporary = (): void =>
  drawers()
    .filter((d) => isOpen(d) && isTemporary(d))
    .forEach((d) => close(d));

/* ------------------------------------------------------------------ */
/* Init                                                               */
/* ------------------------------------------------------------------ */

export function startDrawers(): void {
  if (started) return;
  started = true;

  const all = drawers();
  all.filter(isOpen).forEach((d) => declaredOpen.add(d));

  // Any class change on a drawer (from anywhere) re-syncs state
  const observer = new MutationObserver(sync);
  all.forEach((d) =>
    observer.observe(d, { attributes: true, attributeFilter: ["class"] })
  );

  // Breakpoint reset: close declared-open drawers below, restore them above.
  // Crossing up also closes temporary drawers (a mobile menu left open).
  const bp = getBreakpoint();
  if (bp.drawer && bp.width > 0) {
    if (isBelowBreakpoint()) {
      all.filter((d) => declaredOpen.has(d)).forEach((d) => d.classList.remove(OPEN));
    }
    let wasBelow = isBelowBreakpoint();
    $screen.subscribe(() => {
      const below = isBelowBreakpoint();
      if (below !== wasBelow) {
        for (const d of drawers()) {
          if (declaredOpen.has(d)) d.classList.toggle(OPEN, !below);
          else if (!below) d.classList.remove(OPEN);
        }
        sync();
      }
      wasBelow = below;
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeTemporary();
  });

  document.addEventListener("click", (e) => {
    const target = e.target as Element | null;
    if (!target?.closest) return;
    if (target.closest("uizy-overlay[auto]")) {
      closeTemporary();
      return;
    }
    const drawer = target.closest<HTMLElement>("uizy-drawer[autoclose]");
    if (drawer && target.closest("a[href]") && isTemporary(drawer)) {
      // The link's own navigation decides where focus goes next
      close(drawer, false);
    }
  });

  sync();
}
