import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../i18n";
import { CUT_MARK, useTruncatedTextTooltip } from "./useTruncatedTextTooltip";

const NAME = "Carolina Centurión de las Mercedes";

function Host({ title }: { title?: string }) {
  useTruncatedTextTooltip();
  return (
    <div
      style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
      data-testid="name"
      title={title}
    >
      <span data-testid="inner">{NAME}</span>
    </div>
  );
}

/** jsdom has no layout: say how wide the text is against its box. */
function layout(el: HTMLElement, scrollWidth: number, clientWidth: number) {
  Object.defineProperty(el, "scrollWidth", { configurable: true, value: scrollWidth });
  Object.defineProperty(el, "clientWidth", { configurable: true, value: clientWidth });
}

/** jsdom has no PointerEvent: build one carrying what the hook reads. */
function pointer(type: string, target: Element, init: { pointerType: string; clientX?: number; clientY?: number }) {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(ev, { clientX: 0, clientY: 0, ...init });
  act(() => {
    target.dispatchEvent(ev);
  });
}

const bubble = () => document.querySelector<HTMLElement>('[data-testid="text-cut-tooltip"]');

describe("useTruncatedTextTooltip (HU-141)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("opens a bubble with the full text 150 ms after the pointer rests on cut text, even on a child", () => {
    const { getByTestId } = render(<Host />);
    layout(getByTestId("name"), 300, 120);
    fireEvent.mouseOver(getByTestId("inner"));
    expect(bubble()).toBeNull();
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(bubble()?.getAttribute("role")).toBe("tooltip");
    expect(bubble()?.textContent).toContain(NAME);
    expect(getByTestId("name").getAttribute("aria-describedby")).toBe("text-cut-tooltip");
  });

  it("closes when the pointer leaves, on scroll, on a click and on a key", () => {
    const { getByTestId } = render(<Host />);
    const box = getByTestId("name");
    layout(box, 300, 120);
    const open = () => {
      fireEvent.mouseOver(box);
      act(() => {
        vi.advanceTimersByTime(160);
      });
      expect(bubble()).not.toBeNull();
    };
    open();
    fireEvent.mouseOut(box, { relatedTarget: null });
    expect(bubble()).toBeNull();
    open();
    fireEvent.scroll(document);
    expect(bubble()).toBeNull();
    open();
    fireEvent.mouseDown(box);
    expect(bubble()).toBeNull();
    open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(bubble()).toBeNull();
    expect(box.hasAttribute("aria-describedby")).toBe(false);
  });

  it("shows nothing when the text fits, and nothing for an element with a title of its own", () => {
    const fits = render(<Host />);
    layout(fits.getByTestId("name"), 100, 120);
    fireEvent.mouseOver(fits.getByTestId("inner"));
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(bubble()).toBeNull();
    fits.unmount();

    const own = render(<Host title="Escrito a mano" />);
    layout(own.getByTestId("name"), 300, 120);
    fireEvent.mouseOver(own.getByTestId("name"));
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(bubble()).toBeNull();
    expect(own.getByTestId("name").getAttribute("title")).toBe("Escrito a mano");
  });

  it("underlines (marks) cut text and unmarks it once it fits", () => {
    const { getByTestId } = render(<Host />);
    const box = getByTestId("name");
    layout(box, 300, 120);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(box.hasAttribute(CUT_MARK)).toBe(true);
    layout(box, 100, 120);
    fireEvent(window, new Event("resize"));
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(box.hasAttribute(CUT_MARK)).toBe(false);
  });

  it("does not underline the label of a button, but the bubble still opens on it", () => {
    function InButton() {
      useTruncatedTextTooltip();
      return (
        <button type="button">
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }} data-testid="label">
            {NAME}
          </span>
        </button>
      );
    }
    const { getByTestId } = render(<InButton />);
    const label = getByTestId("label");
    layout(label, 300, 60);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(label.hasAttribute(CUT_MARK)).toBe(false);
    fireEvent.mouseOver(label);
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(bubble()?.textContent).toContain(NAME);
  });

  it("opens a bottom sheet on a long press with a finger, and a short tap does not", () => {
    const { getByTestId } = render(<Host />);
    const box = getByTestId("name");
    layout(box, 300, 120);

    pointer("pointerdown", box, { pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    pointer("pointerup", box, { pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(document.querySelector('[data-testid="text-cut-sheet"]')).toBeNull();

    pointer("pointerdown", box, { pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    const sheet = document.querySelector('[data-testid="text-cut-sheet"]');
    expect(sheet?.textContent).toContain(NAME);
    expect(sheet?.querySelector('[role="dialog"]')).not.toBeNull();
    fireEvent.click(document.querySelector('[data-testid="text-cut-sheet-close"]')!);
    expect(document.querySelector('[data-testid="text-cut-sheet"]')).toBeNull();
  });

  it("the mouse never opens the sheet, and a finger that moves cancels the long press", () => {
    const { getByTestId } = render(<Host />);
    const box = getByTestId("name");
    layout(box, 300, 120);
    pointer("pointerdown", box, { pointerType: "mouse" });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(document.querySelector('[data-testid="text-cut-sheet"]')).toBeNull();

    pointer("pointerdown", box, { pointerType: "touch", clientX: 0, clientY: 0 });
    pointer("pointermove", box, { pointerType: "touch", clientX: 40, clientY: 0 });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(document.querySelector('[data-testid="text-cut-sheet"]')).toBeNull();
  });

  it("removes its marks and listeners when unmounted", () => {
    const { getByTestId, unmount } = render(<Host />);
    const box = getByTestId("name");
    layout(box, 300, 120);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(box.hasAttribute(CUT_MARK)).toBe(true);
    unmount();
    expect(document.querySelector(`[${CUT_MARK}]`)).toBeNull();
  });
});
