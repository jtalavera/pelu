import { useEffect, useLayoutEffect, useRef } from "react";

/**
 * Keeps an element from ever getting shorter than it has been: its `min-height` follows the tallest height it has had.
 *
 * Why: a dialog is centered on the screen, so when a filter leaves fewer rows the dialog shrinks and everything in it —
 * the title and the filter buttons the person just tapped included — moves. Holding the height of the list keeps the
 * dialog the same size while the person switches filters or searches; if a longer list needs more room it grows once.
 *
 * Usage: put `ref` on the box whose height must not shrink (it should lay out its own children, e.g. a flex column
 * whose list is `flex-1`, so a short list leaves the spare room inside the box). The hook measures after every render,
 * before the browser paints, so nothing flickers; on a window resize it starts over, because the layout may differ.
 */
export function useStableMinHeight<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T | null>(null);
  const tallest = useRef(0);

  const measure = () => {
    const el = ref.current;
    if (!el) return;
    el.style.minHeight = "0px";
    tallest.current = Math.max(tallest.current, el.offsetHeight);
    el.style.minHeight = `${tallest.current}px`;
  };

  useLayoutEffect(measure);

  useEffect(() => {
    const onResize = () => {
      tallest.current = 0;
      measure();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return ref;
}
