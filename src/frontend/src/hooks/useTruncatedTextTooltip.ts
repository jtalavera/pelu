import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

/** Marks the elements whose text is cut with «…» right now (CSS draws the dotted underline from it). */
export const CUT_MARK = "data-text-cut";
const BUBBLE_ID = "text-cut-tooltip";
/** How many levels up from the pointer to look for the element that is cutting the text. */
const MAX_DEPTH = 5;
/** The bubble waits this long (the browser's own tooltip waits more than a second). */
const HOVER_DELAY_MS = 150;
/** On a touch screen the full text opens when the finger rests this long on the cut text. */
const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE_PX = 10;
const SCAN_DEBOUNCE_MS = 150;
/** Elements the app cuts with `truncate` / `line-clamp`; scanning only these keeps the check cheap. */
const CANDIDATES = '.truncate, [class*="line-clamp-"], [style*="ellipsis"], [style*="line-clamp"]';
/** Cut labels of controls are not underlined (it would look like a link), but the bubble still works. */
const NO_UNDERLINE = 'button, [role="tab"], [role="menuitem"], [role="option"], th';

/** True when `el` draws «…» (one line, or a `line-clamp`) and the text does not fit. */
export function isTextCut(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  if (style.overflowX === "visible" && style.overflowY === "visible") return false;
  if (style.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1) return true;
  const clamp = style.getPropertyValue("-webkit-line-clamp") || style.getPropertyValue("line-clamp");
  return clamp !== "" && clamp !== "none" && el.scrollHeight > el.clientHeight + 1;
}

/** The nearest element at or above `from` whose text is cut, if any. One with a title of its own keeps that title. */
export function cutTextAncestor(from: EventTarget | null): HTMLElement | null {
  let el = from instanceof HTMLElement ? from : from instanceof Node ? from.parentElement : null;
  for (let depth = 0; el && depth <= MAX_DEPTH; depth += 1, el = el.parentElement) {
    if (!el.hasAttribute("title") && isTextCut(el)) return el;
  }
  return null;
}

function fullText(el: HTMLElement): string {
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

function styleBubble(box: HTMLElement) {
  Object.assign(box.style, {
    position: "fixed",
    zIndex: "2000",
    left: "0px",
    top: "0px",
    boxSizing: "border-box",
    maxWidth: "min(360px, calc(100vw - 16px))",
    padding: "10px 14px",
    borderRadius: "12px",
    background: "#1F2A30",
    color: "#fff",
    border: "1px solid rgba(255,255,255,0.14)",
    boxShadow: "0 10px 28px rgba(20,30,40,0.28)",
    fontSize: "14px",
    lineHeight: "1.35",
    overflowWrap: "anywhere",
    pointerEvents: "none",
    visibility: "hidden",
  } satisfies Partial<CSSStyleDeclaration>);
}

function captionEl(text: string): HTMLElement {
  const cap = document.createElement("div");
  cap.textContent = text;
  Object.assign(cap.style, {
    fontSize: "11px",
    fontWeight: "800",
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    marginBottom: "3px",
  } satisfies Partial<CSSStyleDeclaration>);
  return cap;
}

/** Puts the bubble under the cut text (above it when there is no room), kept inside the window. */
function placeBubble(box: HTMLElement, arrow: HTMLElement, target: HTMLElement) {
  const r = target.getBoundingClientRect();
  const margin = 8;
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const bw = box.offsetWidth;
  const bh = box.offsetHeight;
  const left = Math.max(margin, Math.min(r.left, vw - bw - margin));
  const below = r.bottom + 8 + bh <= vh - margin || r.top - 8 - bh < margin;
  box.style.left = `${Math.round(left)}px`;
  box.style.top = `${Math.round(below ? r.bottom + 8 : r.top - 8 - bh)}px`;
  const ax = Math.max(14, Math.min(r.left + Math.min(r.width / 2, 24) - left - 6, bw - 26));
  arrow.style.left = `${Math.round(ax)}px`;
  arrow.style.top = below ? "-6px" : "";
  arrow.style.bottom = below ? "" : "-6px";
  box.dataset.placement = below ? "below" : "above";
  box.style.visibility = "visible";
}

/**
 * HU-141 · Where a name or a service is cut with «…», the app shows that there is more and shows it in full.
 *
 * One behavior for the whole app (mounted in `AppShell`), nothing to mark cell by cell:
 * - The cut text gets a dotted underline (`[data-text-cut]`, styled in `index.css`), so it is clear there is more.
 * - With the mouse, a dark bubble with the full text opens 150 ms after the pointer rests on it.
 * - On a touch screen, resting the finger on it (long press) opens a bottom sheet with the full text and «Close»; a
 *   plain tap still does what it did (open the row).
 * - Text that fits has neither; if the window grows and it fits, the underline goes away. An element with a `title` of
 *   its own keeps it (no underline, no bubble).
 */
export function useTruncatedTextTooltip() {
  const { t } = useTranslation();
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    let bubble: HTMLElement | null = null;
    let current: HTMLElement | null = null;
    let showTimer: number | undefined;
    let pressTimer: number | undefined;
    let scanTimer: number | undefined;
    let pressStart: { x: number; y: number } | null = null;
    let sheet: HTMLElement | null = null;
    let swallowClickUntil = 0;

    const hide = () => {
      window.clearTimeout(showTimer);
      showTimer = undefined;
      if (current) current.removeAttribute("aria-describedby");
      current = null;
      bubble?.remove();
      bubble = null;
    };

    const show = (el: HTMLElement) => {
      const text = fullText(el);
      if (!text || !el.isConnected) return;
      bubble?.remove();
      const box = document.createElement("div");
      box.id = BUBBLE_ID;
      box.setAttribute("role", "tooltip");
      box.dataset.testid = BUBBLE_ID;
      box.setAttribute("data-testid", BUBBLE_ID);
      styleBubble(box);
      const caption = captionEl(tRef.current("femme.truncatedText.caption"));
      caption.style.color = "#9FB3BE";
      const body = document.createElement("div");
      body.textContent = text;
      const arrow = document.createElement("span");
      Object.assign(arrow.style, {
        position: "absolute",
        width: "12px",
        height: "12px",
        background: "#1F2A30",
        transform: "rotate(45deg)",
      } satisfies Partial<CSSStyleDeclaration>);
      box.append(caption, body, arrow);
      document.body.append(box);
      bubble = box;
      current = el;
      el.setAttribute("aria-describedby", BUBBLE_ID);
      placeBubble(box, arrow, el);
    };

    const closeSheet = () => {
      sheet?.remove();
      sheet = null;
    };

    const openSheet = (el: HTMLElement) => {
      const text = fullText(el);
      if (!text) return;
      closeSheet();
      hide();
      const caption = tRef.current("femme.truncatedText.caption");
      const back = document.createElement("div");
      back.setAttribute("data-testid", "text-cut-sheet");
      Object.assign(back.style, {
        position: "fixed",
        inset: "0",
        zIndex: "2100",
        background: "rgba(15,23,28,0.45)",
      } satisfies Partial<CSSStyleDeclaration>);
      const card = document.createElement("div");
      card.setAttribute("role", "dialog");
      card.setAttribute("aria-modal", "true");
      card.setAttribute("aria-label", caption);
      Object.assign(card.style, {
        position: "absolute",
        left: "0",
        right: "0",
        bottom: "0",
        boxSizing: "border-box",
        padding: "16px 18px calc(18px + env(safe-area-inset-bottom))",
        borderRadius: "22px 22px 0 0",
        background: "rgb(var(--fb-surface))",
        color: "rgb(var(--fb-ink))",
        borderTop: "1px solid rgb(var(--fb-border))",
        boxShadow: "0 -10px 30px rgba(20,30,40,0.2)",
      } satisfies Partial<CSSStyleDeclaration>);
      const cap = captionEl(caption);
      cap.style.color = "rgb(var(--fb-ink-3))";
      const body = document.createElement("div");
      body.textContent = text;
      Object.assign(body.style, {
        fontSize: "17px",
        fontWeight: "700",
        lineHeight: "1.35",
        overflowWrap: "anywhere",
        maxHeight: "50vh",
        overflowY: "auto",
      } satisfies Partial<CSSStyleDeclaration>);
      const close = document.createElement("button");
      close.type = "button";
      close.textContent = tRef.current("femme.truncatedText.close");
      close.setAttribute("data-testid", "text-cut-sheet-close");
      Object.assign(close.style, {
        marginTop: "14px",
        width: "100%",
        minHeight: "44px",
        border: "0",
        borderRadius: "10px",
        background: "rgb(var(--fb-primary))",
        color: "#fff",
        fontSize: "14px",
        fontWeight: "800",
      } satisfies Partial<CSSStyleDeclaration>);
      close.addEventListener("click", closeSheet);
      back.addEventListener("click", (e) => {
        if (e.target === back) closeSheet();
      });
      card.append(cap, body, close);
      back.append(card);
      document.body.append(back);
      sheet = back;
      close.focus();
    };

    const onOver = (e: MouseEvent) => {
      if (sheet) return;
      const el = cutTextAncestor(e.target);
      if (el === current) return;
      hide();
      if (el) showTimer = window.setTimeout(() => show(el), HOVER_DELAY_MS);
    };
    const onOut = (e: MouseEvent) => {
      if (!e.relatedTarget) hide();
    };

    const cancelPress = () => {
      window.clearTimeout(pressTimer);
      pressTimer = undefined;
      pressStart = null;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || sheet) return;
      const el = cutTextAncestor(e.target);
      if (!el) return;
      pressStart = { x: e.clientX, y: e.clientY };
      pressTimer = window.setTimeout(() => {
        pressTimer = undefined;
        swallowClickUntil = Date.now() + 1500;
        openSheet(el);
      }, LONG_PRESS_MS);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!pressStart) return;
      if (Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > MOVE_TOLERANCE_PX) cancelPress();
    };
    /** The tap that ends a long press must not also open the row under the sheet. */
    const onClickCapture = (e: MouseEvent) => {
      if (Date.now() < swallowClickUntil && !sheet?.contains(e.target as Node)) {
        e.preventDefault();
        e.stopPropagation();
        swallowClickUntil = 0;
      }
    };
    const onContextMenu = (e: Event) => {
      if (sheet || pressTimer !== undefined || Date.now() < swallowClickUntil) e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && sheet) closeSheet();
      hide();
    };

    /** Marks what is cut now and unmarks what fits (window resized, text changed). */
    const scan = () => {
      document.querySelectorAll<HTMLElement>(CANDIDATES).forEach((el) => {
        const cut = !el.hasAttribute("title") && isTextCut(el);
        if (cut && !el.closest(NO_UNDERLINE)) el.setAttribute(CUT_MARK, "");
        else el.removeAttribute(CUT_MARK);
      });
      if (current && (!current.isConnected || !isTextCut(current))) hide();
    };
    const scheduleScan = () => {
      window.clearTimeout(scanTimer);
      scanTimer = window.setTimeout(scan, SCAN_DEBOUNCE_MS);
    };
    const observer = new MutationObserver(scheduleScan);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });
    scheduleScan();

    document.addEventListener("mouseover", onOver);
    document.addEventListener("mouseout", onOut);
    document.addEventListener("mousedown", hide);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", cancelPress);
    document.addEventListener("pointercancel", cancelPress);
    document.addEventListener("click", onClickCapture, true);
    document.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("resize", scheduleScan);
    window.addEventListener("blur", hide);
    return () => {
      observer.disconnect();
      window.clearTimeout(scanTimer);
      cancelPress();
      hide();
      closeSheet();
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("mouseout", onOut);
      document.removeEventListener("mousedown", hide);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", cancelPress);
      document.removeEventListener("pointercancel", cancelPress);
      document.removeEventListener("click", onClickCapture, true);
      document.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("resize", scheduleScan);
      window.removeEventListener("blur", hide);
      document.querySelectorAll(`[${CUT_MARK}]`).forEach((el) => el.removeAttribute(CUT_MARK));
    };
  }, []);
}
