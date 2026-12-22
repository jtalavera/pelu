import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "../../test/renderWithTour";
import { InvoiceActionsList, type InvoiceActionItem } from "./InvoiceActionsList";

const item = (key: string, extra: Partial<InvoiceActionItem> = {}): InvoiceActionItem => ({
  key,
  label: `Opción ${key}`,
  hint: `Explica ${key}`,
  icon: <svg data-testid={`icon-${key}`} />,
  testId: `opt-${key}`,
  onSelect: vi.fn(),
  ...extra,
});

describe("InvoiceActionsList (HU-126)", () => {
  afterEach(() => cleanup());

  it("is a menu of menuitems with a name and a one-line hint each", () => {
    render(<InvoiceActionsList testId="lista" items={[item("a"), item("b")]} />);
    const menu = screen.getByTestId("lista");
    expect(menu.getAttribute("role")).toBe("menu");
    const items = within(menu).getAllByRole("menuitem");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain("Opción a");
    expect(items[0]!.textContent).toContain("Explica a");
  });

  it("puts the destructive options last, in red, after one separator, keeping the order of the rest", () => {
    render(
      <InvoiceActionsList
        testId="lista"
        items={[item("anular", { destructive: true }), item("a"), item("b")]}
      />,
    );
    const items = screen.getAllByRole("menuitem");
    expect(items.map((i) => i.getAttribute("data-testid"))).toEqual(["opt-a", "opt-b", "opt-anular"]);
    expect(screen.getAllByRole("separator")).toHaveLength(1);
    expect(items[2]!.innerHTML).toContain("text-danger");
  });

  it("has no separator when nothing is destructive", () => {
    render(<InvoiceActionsList testId="lista" items={[item("a")]} />);
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("selecting an option calls its onSelect; a disabled one does nothing", () => {
    const a = item("a");
    const b = item("b", { disabled: true });
    render(<InvoiceActionsList testId="lista" items={[a, b]} />);
    fireEvent.click(screen.getByTestId("opt-a"));
    fireEvent.click(screen.getByTestId("opt-b"));
    expect(a.onSelect).toHaveBeenCalledTimes(1);
    expect(b.onSelect).not.toHaveBeenCalled();
  });

  it("exposes the hint test id of the option that has one", () => {
    render(<InvoiceActionsList testId="lista" items={[item("a", { hintTestId: "mi-hint" })]} />);
    expect(screen.getByTestId("mi-hint").textContent).toBe("Explica a");
  });

  it("↓ / ↑ move the focus between the enabled options", () => {
    render(<InvoiceActionsList testId="lista" items={[item("a"), item("b", { disabled: true }), item("c")]} />);
    const a = screen.getByTestId("opt-a");
    a.focus();
    fireEvent.keyDown(screen.getByTestId("lista"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByTestId("opt-c"));
    fireEvent.keyDown(screen.getByTestId("lista"), { key: "ArrowUp" });
    expect(document.activeElement).toBe(a);
  });
});
