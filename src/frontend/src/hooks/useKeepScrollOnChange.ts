import { useCallback, useLayoutEffect, useRef, type DependencyList } from "react";

/** What counts as «the control the person just used». */
const INTERACTIVE = "button, a, select, input, textarea, label, summary, [role='tab'], [role='button']";
/** How long after a tap or key press a change of the list is still the effect of that gesture (a search may answer late). */
const GESTURE_WINDOW_MS = 2000;

/** The element that scrolls `el`: the nearest scrollable ancestor, or the page. */
function scrollParent(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const overflowY = getComputedStyle(p).overflowY;
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/**
 * Keeps the control the person just used (a filter chip, a tab, the pager, the search button…) where it is on the
 * screen when the list below it changes its height.
 *
 * Why: when a filter leaves fewer rows the page gets shorter; if the person had scrolled down, the browser pulls the
 * scroll back and everything — the chips they just tapped included — jumps down. The hook remembers where the last
 * tapped/typed control sat, and when `deps` change it scrolls back so that control stays put. If the page is now too
 * short to scroll that far it holds the height of the wrapper (`min-height`) so there is room to.
 *
 * Usage: put `ref` on the element that wraps the controls AND the list, and pass the values that change the list
 * (filter, search text, page, page size, order, the loaded rows…) as `deps`.
 */
export function useKeepScrollOnChange<T extends HTMLElement = HTMLDivElement>(deps: DependencyList) {
  const rootRef = useRef<T | null>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const top = useRef<number | null>(null);
  const at = useRef(0);
  const detach = useRef<(() => void) | null>(null);

  const ref = useCallback((root: T | null) => {
    detach.current?.();
    detach.current = null;
    rootRef.current = root;
    if (!root) return;
    const remember = (e: Event) => {
      const el = (e.target as HTMLElement | null)?.closest?.(INTERACTIVE) as HTMLElement | null;
      if (!el || !root.contains(el)) return;
      anchor.current = el;
      top.current = el.getBoundingClientRect().top;
      at.current = Date.now();
    };
    // The person scrolls between gestures: keep the remembered position current.
    const follow = () => {
      if (anchor.current?.isConnected) top.current = anchor.current.getBoundingClientRect().top;
    };
    root.addEventListener("pointerdown", remember, true);
    root.addEventListener("keydown", remember, true);
    document.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    detach.current = () => {
      root.removeEventListener("pointerdown", remember, true);
      root.removeEventListener("keydown", remember, true);
      document.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, []);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const el = anchor.current;
    const before = top.current;
    if (!root || !el || before === null || !el.isConnected || Date.now() - at.current > GESTURE_WINDOW_MS) return;
    root.style.minHeight = ""; // drop the height held by the previous change; it is measured again below
    const delta = el.getBoundingClientRect().top - before;
    if (Math.abs(delta) >= 1) {
      const scroller = scrollParent(root);
      scroller.scrollTop += delta;
      // Too short to scroll back that far: hold the wrapper's height so there is room, then scroll. The page may
      // absorb part of the extra height (its own min-height), so measure again and add what is still missing.
      const base = root.getBoundingClientRect().height;
      let held = 0;
      for (let i = 0; i < 4; i++) {
        const left = el.getBoundingClientRect().top - before;
        if (left <= 0.5) break;
        held += left;
        root.style.minHeight = `${base + held}px`;
        scroller.scrollTop += el.getBoundingClientRect().top - before;
      }
    }
    top.current = el.getBoundingClientRect().top;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return ref;
}
