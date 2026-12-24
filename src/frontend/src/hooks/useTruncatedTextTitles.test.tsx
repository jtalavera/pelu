import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useTruncatedTextTitles } from "./useTruncatedTextTitles";

function Host({ cut, extra }: { cut: boolean; extra?: Record<string, string> }) {
  useTruncatedTextTitles();
  return (
    <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} data-testid="name" {...extra}>
      <span data-testid="inner">Carolina Centurión de las Mercedes</span>
      <i hidden data-cut={String(cut)} />
    </div>
  );
}

/** jsdom has no layout: say how wide the text is against its box. */
function layout(el: HTMLElement, scrollWidth: number, clientWidth: number) {
  Object.defineProperty(el, "scrollWidth", { configurable: true, value: scrollWidth });
  Object.defineProperty(el, "clientWidth", { configurable: true, value: clientWidth });
}

describe("useTruncatedTextTitles (HU-138)", () => {
  afterEach(cleanup);

  it("gives the full text as title when it is cut, even when the pointer is on a child", () => {
    const { getByTestId } = render(<Host cut />);
    const box = getByTestId("name");
    layout(box, 300, 120);
    fireEvent.mouseOver(getByTestId("inner"));
    expect(box.getAttribute("title")).toBe("Carolina Centurión de las Mercedes");
  });

  it("adds no title when the text fits", () => {
    const { getByTestId } = render(<Host cut={false} />);
    const box = getByTestId("name");
    layout(box, 100, 120);
    fireEvent.mouseOver(getByTestId("inner"));
    expect(box.hasAttribute("title")).toBe(false);
  });

  it("takes its own title away once the text fits again, but never one written by hand", () => {
    const { getByTestId, unmount } = render(<Host cut />);
    const box = getByTestId("name");
    layout(box, 300, 120);
    fireEvent.mouseOver(box);
    expect(box.getAttribute("title")).toBeTruthy();
    layout(box, 100, 120);
    fireEvent.mouseOver(box);
    expect(box.hasAttribute("title")).toBe(false);
    unmount();

    const hand = render(<Host cut extra={{ title: "Escrito a mano" }} />);
    const box2 = hand.getByTestId("name");
    layout(box2, 300, 120);
    fireEvent.mouseOver(box2);
    expect(box2.getAttribute("title")).toBe("Escrito a mano");
  });
});
