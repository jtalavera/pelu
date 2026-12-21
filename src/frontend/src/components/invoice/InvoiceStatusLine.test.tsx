import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "../../test/renderWithTour";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../../i18n";
import { InvoiceStatusLine, hasInvoiceStatusLine } from "./InvoiceStatusLine";

function renderLine(invoice: { status: string; sifenSubmissionStatus?: string | null }) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <InvoiceStatusLine invoice={invoice} />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("InvoiceStatusLine (HU-121)", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
  });
  afterEach(() => cleanup());

  it("says «Enviando a SIFEN…» in one soft line while SIFEN works", () => {
    renderLine({ status: "ISSUED", sifenSubmissionStatus: "QUEUED" });
    const line = screen.getByTestId("invoice-status-line");
    expect(line.getAttribute("data-invoice-state")).toBe("processing");
    expect(screen.getByTestId("invoice-status-line-text").textContent).toBe("Enviando a SIFEN…");
  });

  it("turns into «Aprobado por SIFEN» once SIFEN answers", () => {
    renderLine({ status: "ISSUED", sifenSubmissionStatus: "APPROVED" });
    expect(screen.getByTestId("invoice-status-line").getAttribute("data-invoice-state")).toBe("issued");
    expect(screen.getByTestId("invoice-status-line-text").textContent).toBe("Aprobado por SIFEN");
  });

  it("says «Requiere atención» when SIFEN rejected the invoice", () => {
    renderLine({ status: "ISSUED", sifenSubmissionStatus: "REJECTED" });
    expect(screen.getByTestId("invoice-status-line").getAttribute("data-invoice-state")).toBe("attention");
    expect(screen.getByTestId("invoice-status-line-text").textContent).toBe("Requiere atención");
  });

  it("is not drawn for voided or never-sent invoices (they keep the plain pill)", () => {
    expect(hasInvoiceStatusLine({ status: "VOIDED", sifenSubmissionStatus: "APPROVED" })).toBe(false);
    expect(hasInvoiceStatusLine({ status: "ISSUED", sifenSubmissionStatus: null })).toBe(false);
    renderLine({ status: "ISSUED", sifenSubmissionStatus: null });
    expect(screen.queryByTestId("invoice-status-line")).toBeNull();
  });
});
