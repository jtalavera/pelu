import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "../../test/renderWithTour";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../../i18n";
import { InvoicePanelSheet } from "./InvoicePanelSheet";

function renderSheet(
  onClose: () => void,
  onOuterKey?: (e: KeyboardEvent) => void,
  extra: Partial<ComponentProps<typeof InvoicePanelSheet>> = {},
) {
  if (onOuterKey) document.addEventListener("keydown", onOuterKey);
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <div className="relative">
          <InvoicePanelSheet panel="share" onClose={onClose} {...extra}>
            <input aria-label="correo" />
          </InvoicePanelSheet>
        </div>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("InvoicePanelSheet (HU-120)", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
  });
  afterEach(() => cleanup());

  it("renders the panel in a labelled sheet and closes from ✕ and from the scrim", () => {
    const onClose = vi.fn();
    renderSheet(onClose);
    expect(screen.getByTestId("invoice-panel-share").getAttribute("aria-label")).toBe("Compartir comprobante");
    fireEvent.click(screen.getByTestId("invoice-panel-close-share"));
    fireEvent.click(screen.getByTestId("invoice-panel-scrim"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("Escape closes only the sheet (the dialog behind never hears it)", () => {
    const onClose = vi.fn();
    const outer = vi.fn();
    renderSheet(onClose, outer);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    document.removeEventListener("keydown", outer);
  });

  it("HU-126 · the scrim also covers the dialog's own border (-inset-px)", () => {
    renderSheet(vi.fn());
    expect(screen.getByTestId("invoice-panel-scrim").className).toContain("-inset-px");
  });

  it("HU-126 · with a title the header is one row: «‹ back», title and ✕; the back link goes back", () => {
    const onBack = vi.fn();
    renderSheet(vi.fn(), undefined, { title: "Revalidar", onBack, backLabel: "Más acciones" });
    expect(screen.getByTestId("invoice-panel-title").textContent).toBe("Revalidar");
    const back = screen.getByTestId("invoice-panel-back");
    expect(back.textContent).toContain("Más acciones");
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("HU-126 · without a title (the tips sheet) the header only holds the ✕", () => {
    renderSheet(vi.fn());
    expect(screen.queryByTestId("invoice-panel-title")).toBeNull();
    expect(screen.queryByTestId("invoice-panel-back")).toBeNull();
    expect(screen.getByTestId("invoice-panel-close-share")).toBeTruthy();
  });

  it("HU-126 · `tall` gives the sheet a minimum height of its own", () => {
    renderSheet(vi.fn(), undefined, { tall: true });
    expect(screen.getByTestId("invoice-panel-share").className).toContain("min-h-[min(100%,26rem)]");
  });

  it("HU-129 · placement=\"center\" floats in the middle of the dialog (no bottom anchor, no drag handle); the default still rises from the bottom", () => {
    const { unmount } = renderSheet(vi.fn());
    const bottom = screen.getByTestId("invoice-panel-share");
    expect(bottom.getAttribute("data-placement")).toBe("bottom");
    expect(bottom.className).toContain("bottom-0");
    unmount();

    renderSheet(vi.fn(), undefined, { placement: "center" });
    const centered = screen.getByTestId("invoice-panel-share");
    expect(centered.getAttribute("data-placement")).toBe("center");
    expect(centered.className).toContain("top-1/2");
    expect(centered.className).not.toContain("bottom-0");
    // Closing still works the same way.
    expect(screen.getByTestId("invoice-panel-scrim")).toBeTruthy();
  });
});
