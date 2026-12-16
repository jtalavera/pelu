import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/platformWhatsapp";
import * as download from "../api/downloadSifenKude";
import type { UsageReport } from "../api/platformWhatsapp";
import i18n from "../i18n";
import { PlatformWhatsAppUsage } from "./PlatformWhatsAppUsage";

vi.mock("../api/platformWhatsapp", () => ({
  getUsageReport: vi.fn(),
  fetchUsageReportCsv: vi.fn(),
}));
vi.mock("../api/downloadSifenKude", () => ({ triggerBrowserDownload: vi.fn() }));

const report: UsageReport = {
  month: "2026-12",
  rows: [
    { tenantId: 1, tenantName: "Salón Bella", otp: 5, booking: 3, reminder: 2, other: 0, total: 10 },
    { tenantId: 2, tenantName: "Salón Otro", otp: 1, booking: 0, reminder: 0, other: 1, total: 2 },
  ],
  total: 12,
};

function show() {
  render(
    <I18nextProvider i18n={i18n}>
      <PlatformWhatsAppUsage />
    </I18nextProvider>,
  );
}

describe("PlatformWhatsAppUsage (HU-WAP-08 criterio 5)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    void i18n.changeLanguage("es");
    vi.mocked(api.getUsageReport).mockReset().mockResolvedValue(report);
    vi.mocked(api.fetchUsageReportCsv).mockReset().mockResolvedValue({ blob: new Blob(["csv"]), filename: "whatsapp-usage-2026-12.csv" });
    vi.mocked(download.triggerBrowserDownload).mockReset();
  });

  it("lists each salon with its quantities by purpose and the total, for the current month", async () => {
    show();
    expect((await screen.findByTestId("whatsapp-usage-row-1")).textContent).toContain("Salón Bella");
    expect(screen.getByTestId("whatsapp-usage-row-1").textContent).toContain("10");
    expect(screen.getByTestId("whatsapp-usage-row-2").textContent).toContain("Salón Otro");
    expect(screen.getByTestId("whatsapp-usage-total").textContent).toBe("12");
    expect((screen.getByLabelText("Mes") as HTMLInputElement).value).toBe("2026-12");
    expect(api.getUsageReport).toHaveBeenCalledWith(undefined);
  });

  it("never shows a cost: only quantities", async () => {
    show();
    await screen.findByTestId("whatsapp-usage-table");
    expect(screen.getByTestId("whatsapp-usage").textContent).not.toMatch(/Gs\.|USD|\$/);
  });

  it("asks for another month", async () => {
    show();
    const month = (await screen.findByLabelText("Mes")) as HTMLInputElement;
    vi.mocked(api.getUsageReport).mockResolvedValue({ month: "2026-11", rows: [], total: 0 });
    await userEvent.clear(month);
    await userEvent.type(month, "2026-11");
    await waitFor(() => expect(api.getUsageReport).toHaveBeenLastCalledWith("2026-11"));
    expect(await screen.findByTestId("whatsapp-usage-empty")).toBeTruthy();
  });

  it("downloads the CSV of the month shown", async () => {
    show();
    await userEvent.click(await screen.findByTestId("whatsapp-usage-csv"));
    await waitFor(() => expect(api.fetchUsageReportCsv).toHaveBeenCalledWith("2026-12"));
    await waitFor(() => expect(download.triggerBrowserDownload).toHaveBeenCalled());
    expect(vi.mocked(download.triggerBrowserDownload).mock.calls[0][1]).toBe("whatsapp-usage-2026-12.csv");
  });

  it("shows the error when the report cannot be read", async () => {
    vi.mocked(api.getUsageReport).mockRejectedValue(new Error(JSON.stringify({ error: "INVALID_MONTH" })));
    show();
    expect((await screen.findByTestId("whatsapp-usage-error")).textContent).toContain("mes válido");
  });
});
