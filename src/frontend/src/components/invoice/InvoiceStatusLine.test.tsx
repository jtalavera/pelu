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

describe("InvoiceStatusLine (HU-123)", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
  });
  afterEach(() => cleanup());

  it("says «En cola» + «Pendiente» while the invoice is signed but has not left yet", () => {
    renderLine({ status: "ISSUED", sifenSubmissionStatus: "QUEUED" });
    const line = screen.getByTestId("invoice-status-line");
    expect(line.getAttribute("data-invoice-state")).toBe("processing");
    expect(line.getAttribute("data-sifen-stage")).toBe("queued");
    expect(screen.getByTestId("invoice-status-line-text").textContent).toBe("En cola");
    expect(screen.getByTestId("invoice-status-line-pill").textContent).toBe("Pendiente");
  });

  it("says «Enviado a SIFEN» + «Pendiente» once it left and SIFEN has not answered", () => {
    renderLine({ status: "ISSUED", sifenSubmissionStatus: "PENDING_VERIFICATION" });
    const line = screen.getByTestId("invoice-status-line");
    expect(line.getAttribute("data-invoice-state")).toBe("processing");
    expect(line.getAttribute("data-sifen-stage")).toBe("sent");
    expect(screen.getByTestId("invoice-status-line-text").textContent).toBe("Enviado a SIFEN");
    expect(screen.getByTestId("invoice-status-line-pill").textContent).toBe("Pendiente");
    expect(screen.getByTestId("invoice-status-line-pill").getAttribute("data-status-tone")).toBe("warning");
  });

  it("never draws a spinner: nothing is being sent any more", () => {
    renderLine({ status: "ISSUED", sifenSubmissionStatus: "PENDING_VERIFICATION" });
    expect(screen.getByTestId("invoice-status-line").querySelector(".animate-spin, svg")).toBeNull();
  });

  it("turns the pill into «Aprobado» (green) once SIFEN answers", () => {
    renderLine({ status: "ISSUED", sifenSubmissionStatus: "APPROVED" });
    expect(screen.getByTestId("invoice-status-line").getAttribute("data-invoice-state")).toBe("issued");
    expect(screen.getByTestId("invoice-status-line-text").textContent).toBe("Enviado a SIFEN");
    expect(screen.getByTestId("invoice-status-line-pill").textContent).toBe("Aprobado");
    expect(screen.getByTestId("invoice-status-line-pill").getAttribute("data-status-tone")).toBe("success");
  });

  it("turns the pill into «Rechazado» (red) when SIFEN rejected the invoice", () => {
    renderLine({ status: "ISSUED", sifenSubmissionStatus: "REJECTED" });
    expect(screen.getByTestId("invoice-status-line").getAttribute("data-invoice-state")).toBe("attention");
    expect(screen.getByTestId("invoice-status-line-pill").textContent).toBe("Rechazado");
    expect(screen.getByTestId("invoice-status-line-pill").getAttribute("data-status-tone")).toBe("danger");
  });

  it("is not drawn for voided or never-sent invoices (they keep the plain pill)", () => {
    expect(hasInvoiceStatusLine({ status: "VOIDED", sifenSubmissionStatus: "APPROVED" })).toBe(false);
    expect(hasInvoiceStatusLine({ status: "ISSUED", sifenSubmissionStatus: null })).toBe(false);
    renderLine({ status: "ISSUED", sifenSubmissionStatus: null });
    expect(screen.queryByTestId("invoice-status-line")).toBeNull();
  });
});
