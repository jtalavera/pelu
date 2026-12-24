import { useEffect } from "react";

/** Marks the `title` this hook wrote, so it can be refreshed or removed without touching a title someone else set. */
const AUTO = "data-auto-title";
/** How many levels up from the pointer to look for the element that is cutting the text. */
const MAX_DEPTH = 5;

/** True when `el` draws «…» (one line, or a `line-clamp`) and the text does not fit. */
export function isTextCut(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  if (style.overflowX === "visible" && style.overflowY === "visible") return false;
  if (style.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1) return true;
  const clamp = style.getPropertyValue("-webkit-line-clamp") || style.getPropertyValue("line-clamp");
  return clamp !== "" && clamp !== "none" && el.scrollHeight > el.clientHeight + 1;
}

/** The nearest element at or above `from` whose text is cut, if any. */
export function cutTextAncestor(from: EventTarget | null): HTMLElement | null {
  let el = from instanceof HTMLElement ? from : from instanceof Node ? from.parentElement : null;
  for (let depth = 0; el && depth <= MAX_DEPTH; depth += 1, el = el.parentElement) {
    if (isTextCut(el)) return el;
  }
  return null;
}

/**
 * HU-138 · Where a name or a service is cut with «…», pointing at it shows the whole text.
 *
 * One listener for the whole app instead of a `title` on every cell: on `mouseover` it looks for the element that is
 * cutting the text and, only if the text really does not fit, gives it a `title` with the full text (the browser's own
 * tooltip). If the window grows and everything fits, the `title` it wrote is taken away. A `title` written by hand is
 * never touched.
 */
export function useTruncatedTextTitles() {
  useEffect(() => {
    const onOver = (e: MouseEvent) => {
      const el = cutTextAncestor(e.target);
      if (el) {
        if (el.hasAttribute("title") && !el.hasAttribute(AUTO)) return;
        const full = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        if (full) {
          el.setAttribute("title", full);
          el.setAttribute(AUTO, "");
        }
        return;
      }
      // Not cut (anymore): drop an old automatic title from what the pointer is over.
      for (let n = e.target instanceof HTMLElement ? e.target : null, d = 0; n && d <= MAX_DEPTH; n = n.parentElement, d += 1) {
        if (n.hasAttribute(AUTO)) {
          n.removeAttribute("title");
          n.removeAttribute(AUTO);
        }
      }
    };
    document.addEventListener("mouseover", onOver);
    return () => document.removeEventListener("mouseover", onOver);
  }, []);
}
