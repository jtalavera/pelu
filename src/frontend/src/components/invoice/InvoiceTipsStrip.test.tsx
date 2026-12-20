import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "../../test/renderWithTour";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../../i18n";
import { InvoiceTipsStrip } from "./InvoiceTipsStrip";

function renderStrip(invoiceTotal: number, tipsTotal: number) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <InvoiceTipsStrip invoiceTotal={invoiceTotal} tipsTotal={tipsTotal} />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("InvoiceTipsStrip (HU-109)", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
  });
  afterEach(() => cleanup());

  it("shows the invoice, the tip and what was collected (their sum)", () => {
    renderStrip(90000, 10000);
    expect(screen.getByTestId("invoice-tips-strip-invoice").textContent).toContain("Comprobante");
    expect(screen.getByTestId("invoice-tips-strip-invoice").textContent).toContain("90.000");
    expect(screen.getByTestId("invoice-tips-strip-tip").textContent).toContain("+ Propina");
    expect(screen.getByTestId("invoice-tips-strip-tip").textContent).toContain("10.000");
    expect(screen.getByTestId("invoice-tips-strip-total").textContent).toContain("= Cobrado");
    expect(screen.getByTestId("invoice-tips-strip-total").textContent).toContain("100.000");
  });

  it("adds up several tips and is a labelled group for screen readers", () => {
    renderStrip(90000, 15000);
    expect(screen.getByTestId("invoice-tips-strip-total").textContent).toContain("105.000");
    expect(screen.getByRole("group", { name: "Resumen del cobro" })).toBeTruthy();
  });

  it("speaks English", async () => {
    await i18n.changeLanguage("en");
    renderStrip(90000, 10000);
    expect(screen.getByTestId("invoice-tips-strip-tip").textContent).toContain("+ Tip");
    expect(screen.getByTestId("invoice-tips-strip-total").textContent).toContain("= Collected");
  });
});
