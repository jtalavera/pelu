import { act, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useKeepScrollOnChange } from "./useKeepScrollOnChange";

/**
 * jsdom has no layout: the chip's «top» is simulated from the page's scroll position and from how tall the list is,
 * like a browser would (the page can only scroll as far as its height allows).
 */
const VIEWPORT = 600;
const HEAD = 400; // everything above the chips
let scrollY = 0;
let listHeight = 1000;

function maxScroll(extra: number) {
  return Math.max(0, HEAD + 50 + listHeight + extra - VIEWPORT);
}

function Screen() {
  const [rows, setRows] = useState(40);
  const ref = useKeepScrollOnChange([rows]);
  return (
    <div ref={ref} data-testid="root">
      <button type="button" data-testid="chip" onClick={() => {
          listHeight = rows === 40 ? 100 : 1000;
          // The browser pulls the scroll back as soon as the page gets shorter than where the person had scrolled.
          scrollY = Math.min(scrollY, Math.max(0, HEAD + 50 + listHeight - VIEWPORT));
          setRows(rows === 40 ? 2 : 40);
        }}>
        filter
      </button>
    </div>
  );
}

function wire(root: HTMLElement, chip: HTMLElement) {
  const extra = () => (root.style.minHeight ? parseFloat(root.style.minHeight) - (50 + listHeight) : 0);
  Object.defineProperty(document, "scrollingElement", { configurable: true, get: () => scroller });
  chip.getBoundingClientRect = () => ({ top: HEAD - scrollY, bottom: HEAD - scrollY + 44, left: 0, right: 0, width: 0, height: 44, x: 0, y: HEAD - scrollY, toJSON: () => ({}) }) as DOMRect;
  root.getBoundingClientRect = () => {
    const h = Math.max(50 + listHeight, root.style.minHeight ? parseFloat(root.style.minHeight) : 0);
    return { top: HEAD - scrollY, bottom: HEAD - scrollY + h, left: 0, right: 0, width: 0, height: h, x: 0, y: HEAD - scrollY, toJSON: () => ({}) } as DOMRect;
  };
  void extra;
}

const scroller = {
  get scrollTop() {
    return scrollY;
  },
  set scrollTop(v: number) {
    const rootEl = document.querySelector<HTMLElement>("[data-testid=root]");
    const held = rootEl?.style.minHeight ? Math.max(0, parseFloat(rootEl.style.minHeight) - (50 + listHeight)) : 0;
    scrollY = Math.min(Math.max(0, v), maxScroll(held));
  },
  get scrollHeight() {
    return HEAD + 50 + listHeight + 200;
  },
  clientHeight: VIEWPORT,
} as unknown as HTMLElement;

afterEach(() => {
  scrollY = 0;
  listHeight = 1000;
});

describe("useKeepScrollOnChange", () => {
  it("keeps the tapped control where it was when the list gets much shorter", () => {
    const { getByTestId } = render(<Screen />);
    const chip = getByTestId("chip");
    wire(getByTestId("root"), chip);
    scrollY = 300; // the person had scrolled down: the chip sits at top = 100
    const before = chip.getBoundingClientRect().top;

    fireEvent.pointerDown(chip);
    act(() => {
      fireEvent.click(chip);
    });

    // Without the hook the page clamps to scrollY = 0 and the chip jumps from 100 to 400.
    expect(Math.abs(chip.getBoundingClientRect().top - before)).toBeLessThanOrEqual(1);
  });

  it("does nothing when the change did not come from a tap or a key press", () => {
    const { getByTestId } = render(<Screen />);
    const chip = getByTestId("chip");
    wire(getByTestId("root"), chip);
    scrollY = 300;
    act(() => {
      fireEvent.click(chip); // no pointerdown: e.g. a programmatic change
    });
    expect(getByTestId("root").style.minHeight).toBe("");
  });

  it("drops the held height on the next change, so it never accumulates", () => {
    const { getByTestId } = render(<Screen />);
    const chip = getByTestId("chip");
    const root = getByTestId("root");
    wire(root, chip);
    scrollY = 300;
    fireEvent.pointerDown(chip);
    act(() => {
      fireEvent.click(chip);
    });
    const held = root.style.minHeight;
    expect(held).not.toBe("");
    fireEvent.pointerDown(chip);
    act(() => {
      fireEvent.click(chip); // back to the long list
    });
    expect(root.style.minHeight).toBe("");
  });
});
