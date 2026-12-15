import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import * as api from "../api/platformQuotas";
import * as whatsapp from "../api/platformWhatsapp";
import type { QuotaScreen, SalonQuota } from "../api/platformQuotas";
import i18n from "../i18n";
import PlatformQuotasPage from "./PlatformQuotasPage";

vi.mock("../api/platformQuotas", () => ({
  getQuotas: vi.fn(),
  saveQuotaDefaults: vi.fn(),
  saveSalonQuota: vi.fn(),
}));
vi.mock("../api/platformWhatsapp", () => ({ acknowledgeWhatsAppAlert: vi.fn() }));

function salon(id: number, name: string, extra: Partial<SalonQuota> = {}): SalonQuota {
  return {
    tenantId: id,
    tenantName: name,
    whatsappOverride: null,
    invoicesOverride: null,
    whatsappLimit: 500,
    invoicesLimit: 100,
    whatsappUsed: 10,
    invoicesUsed: 5,
    ...extra,
  };
}

function screenData(salons: SalonQuota[], alerts: QuotaScreen["alerts"] = []): QuotaScreen {
  return {
    overview: {
      month: "2026-12",
      defaults: { whatsappMonthlyPerSalon: 500, invoicesMonthlyPerSalon: 100, warnPercent: 80 },
      salons,
    },
    alerts,
  };
}

function renderPage() {
  return render(
    <MemoryRouter>
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <PlatformQuotasPage />
        </ThemeProvider>
      </I18nextProvider>
    </MemoryRouter>,
  );
}

describe("PlatformQuotasPage", () => {
  afterEach(cleanup);

  beforeEach(() => {
    void i18n.changeLanguage("en");
    vi.mocked(api.getQuotas).mockReset();
    vi.mocked(api.saveQuotaDefaults).mockReset();
    vi.mocked(api.saveSalonQuota).mockReset();
    vi.mocked(whatsapp.acknowledgeWhatsAppAlert).mockReset();
  });

  it("shows what each salon used against its quota, WhatsApp cut and invoices only alerting", async () => {
    vi.mocked(api.getQuotas).mockResolvedValue(
      screenData([
        salon(1, "Ok Salon"),
        salon(2, "Near Salon", { whatsappUsed: 400, invoicesUsed: 80 }),
        salon(3, "Over Salon", { whatsappUsed: 500, invoicesUsed: 101 }),
        salon(4, "Free Salon", { whatsappLimit: 0, invoicesLimit: 0, whatsappUsed: 9000 }),
      ]),
    );
    renderPage();
    await screen.findByTestId("quotas-table");
    expect(screen.getByTestId("quota-whatsapp-1").dataset.status).toBe("ok");
    expect(screen.getByTestId("quota-whatsapp-2").dataset.status).toBe("warn");
    expect(screen.getByTestId("quota-whatsapp-3").dataset.status).toBe("blocked");
    expect(screen.getByTestId("quota-invoices-3").dataset.status).toBe("exceeded");
    expect(screen.getByTestId("quota-whatsapp-4").dataset.status).toBe("none");
    expect(screen.getByTestId("quota-whatsapp-3").textContent).toContain("500 of 500");
    expect(screen.getByTestId("quota-row-3").dataset.over).toBe("true");
    expect(screen.getByTestId("quota-row-1").dataset.over).toBe("false");
    // exactly at the invoices quota is still within it: only past it is "exceeded"
    expect(screen.getByTestId("quota-invoices-1").dataset.status).toBe("ok");
  });

  it("validates the default quota with the rule and an example, and saves it", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getQuotas).mockResolvedValue(screenData([salon(1, "Ok Salon")]));
    renderPage();
    const wa = await screen.findByLabelText("WhatsApp messages per salon per month");
    await user.clear(wa);
    await user.type(wa, "-5");
    await user.click(screen.getByTestId("quotas-defaults-save"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("whole number from 0 to 1,000,000");
    expect(alert.textContent).toContain("Example: 500");
    expect(api.saveQuotaDefaults).not.toHaveBeenCalled();

    await user.clear(wa);
    await user.type(wa, "800");
    vi.mocked(api.saveQuotaDefaults).mockResolvedValue(screenData([salon(1, "Ok Salon")]));
    await user.click(screen.getByTestId("quotas-defaults-save"));
    await waitFor(() =>
      expect(api.saveQuotaDefaults).toHaveBeenCalledWith({
        whatsappMonthlyPerSalon: 800,
        invoicesMonthlyPerSalon: 100,
        warnPercent: 80,
      }),
    );
    expect(await screen.findByTestId("quotas-defaults-saved")).toBeTruthy();
  });

  it("sets a salon's own quota (empty = default) and can clear it", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getQuotas).mockResolvedValue(
      screenData([salon(1, "Ok Salon"), salon(2, "Own Salon", { whatsappOverride: 900, whatsappLimit: 900 })]),
    );
    renderPage();
    await user.click(await screen.findByTestId("quota-edit-1"));
    const form = screen.getByTestId("quotas-edit");
    await user.type(within(form).getByLabelText("WhatsApp per month"), "800");
    const both = screenData([
      salon(1, "Ok Salon", { whatsappOverride: 800, whatsappLimit: 800 }),
      salon(2, "Own Salon", { whatsappOverride: 900, whatsappLimit: 900 }),
    ]);
    vi.mocked(api.saveSalonQuota).mockResolvedValue(both);
    await user.click(screen.getByTestId("quotas-own-save"));
    await waitFor(() => expect(api.saveSalonQuota).toHaveBeenCalledWith(1, 800, null));
    expect(await screen.findByTestId("quotas-own-saved")).toBeTruthy();

    await user.click(screen.getByTestId("quota-edit-2"));
    await user.click(screen.getByTestId("quotas-own-clear"));
    await waitFor(() => expect(api.saveSalonQuota).toHaveBeenCalledWith(2, null, null));
  });

  it("rejects an invalid own quota without calling the API", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getQuotas).mockResolvedValue(screenData([salon(1, "Ok Salon")]));
    renderPage();
    await user.click(await screen.findByTestId("quota-edit-1"));
    await user.type(screen.getByLabelText("Invoices per month"), "2000000");
    await user.click(screen.getByTestId("quotas-own-save"));
    expect((await screen.findByRole("alert")).textContent).toContain("Example: 800");
    expect(api.saveSalonQuota).not.toHaveBeenCalled();
  });

  it("lists the open quota alerts and dismisses one", async () => {
    const user = userEvent.setup();
    const alert = {
      id: 9,
      category: "QUOTA_INVOICES_EXCEEDED",
      subject: "salon:3:2026-12",
      detail: "El salón Over Salon superó su cupo de facturas del mes (101 de 100; las anuladas cuentan).",
      createdAt: "2026-12-15T12:00:00Z",
    };
    vi.mocked(api.getQuotas)
      .mockResolvedValueOnce(screenData([salon(3, "Over Salon")], [alert]))
      .mockResolvedValue(screenData([salon(3, "Over Salon")]));
    vi.mocked(whatsapp.acknowledgeWhatsAppAlert).mockResolvedValue({} as never);
    renderPage();
    const row = await screen.findByTestId("quotas-alert-9");
    expect(row.textContent).toContain("Invoices quota exceeded");
    expect(row.textContent).toContain("101 de 100");
    await user.click(within(row).getByRole("button", { name: "Dismiss alert" }));
    await waitFor(() => expect(whatsapp.acknowledgeWhatsAppAlert).toHaveBeenCalledWith(9));
    expect(await screen.findByTestId("quotas-no-alerts")).toBeTruthy();
  });
});
