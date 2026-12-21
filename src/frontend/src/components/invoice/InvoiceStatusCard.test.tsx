import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "../../test/renderWithTour";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../../i18n";
import { InvoiceStatusCard, hasInvoiceStatusCard } from "./InvoiceStatusCard";

function renderCard(invoice: { status: string; sifenSubmissionStatus?: string | null }) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <InvoiceStatusCard invoice={invoice} />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("InvoiceStatusCard (HU-120)", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
  });
  afterEach(() => cleanup());

  it("says «En proceso» and «Enviando a SIFEN» in one card while SIFEN works", () => {
    renderCard({ status: "ISSUED", sifenSubmissionStatus: "QUEUED" });
    const card = screen.getByTestId("invoice-status-card");
    expect(card.getAttribute("data-invoice-state")).toBe("processing");
    expect(screen.getByTestId("invoice-status-card-title").textContent).toBe("En proceso");
    expect(screen.getByTestId("invoice-detail-processing-note").textContent).toContain("Enviando a SIFEN");
  });

  it("turns into an approved card once SIFEN answers", () => {
    renderCard({ status: "ISSUED", sifenSubmissionStatus: "APPROVED" });
    expect(screen.getByTestId("invoice-status-card").getAttribute("data-invoice-state")).toBe("issued");
    expect(screen.getByTestId("invoice-status-card-title").textContent).toBe("Aprobada");
    expect(screen.getByTestId("invoice-status-card-note").textContent).toContain("SIFEN validó");
    expect(screen.queryByTestId("invoice-detail-processing-note")).toBeNull();
  });

  it("is not drawn for voided, rejected or never-sent invoices (they keep the plain pill)", () => {
    expect(hasInvoiceStatusCard({ status: "VOIDED", sifenSubmissionStatus: "APPROVED" })).toBe(false);
    expect(hasInvoiceStatusCard({ status: "ISSUED", sifenSubmissionStatus: "REJECTED" })).toBe(false);
    expect(hasInvoiceStatusCard({ status: "ISSUED", sifenSubmissionStatus: null })).toBe(false);
    renderCard({ status: "ISSUED", sifenSubmissionStatus: null });
    expect(screen.queryByTestId("invoice-status-card")).toBeNull();
  });
});
