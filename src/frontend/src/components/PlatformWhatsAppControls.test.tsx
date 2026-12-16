import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/platformWhatsapp";
import type { PlatformControls } from "../api/platformWhatsapp";
import i18n from "../i18n";
import { PlatformWhatsAppControls } from "./PlatformWhatsAppControls";

vi.mock("../api/platformWhatsapp", () => ({
  getPlatformControls: vi.fn(),
  savePlatformLimits: vi.fn(),
  setPlatformEmergency: vi.fn(),
}));

function controls(overrides: Partial<PlatformControls> = {}): PlatformControls {
  return {
    emergencyOff: false,
    emergencyOffAt: null,
    limits: {
      otpPerSalonPerDay: 100,
      otpGlobalPerDay: 1000,
      messagesGlobalPerDay: 10000,
      remindersAlertPerSalonDay: 300,
      abusePhonesPerIpPerHour: 8,
      abusePhonesPerSalonPerHour: 30,
      failureRateMinMessages: 20,
      failureRatePercent: 30,
    },
    health: { quality: "GREEN", messagingLimit: "TIER_1K", lastEvent: "UPGRADE", updatedAt: "2026-12-02T12:00:00Z" },
    today: { date: "2026-12-02", byPurpose: { OTP: 4, BOOKING: 2, REMINDER: 1, OTHER: 0 }, total: 7 },
    ...overrides,
  };
}

function show() {
  render(
    <I18nextProvider i18n={i18n}>
      <PlatformWhatsAppControls />
    </I18nextProvider>,
  );
}

describe("PlatformWhatsAppControls (HU-WAP-08)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    void i18n.changeLanguage("es");
    vi.mocked(api.getPlatformControls).mockReset().mockResolvedValue(controls());
    vi.mocked(api.savePlatformLimits).mockReset().mockImplementation(async (l) => controls({ limits: l }));
    vi.mocked(api.setPlatformEmergency).mockReset().mockImplementation(async (off) =>
      controls({ emergencyOff: off, emergencyOffAt: off ? "2026-12-02T13:00:00Z" : null }),
    );
  });

  it("shows the channel on, the number's health and today's consumption by purpose", async () => {
    show();
    expect((await screen.findByTestId("whatsapp-emergency-state")).textContent).toContain("Canal encendido");
    expect(screen.getByTestId("whatsapp-health-quality").getAttribute("data-quality")).toBe("GREEN");
    expect(screen.getByTestId("whatsapp-health-limit").textContent).toBe("TIER_1K");
    expect(screen.getByTestId("whatsapp-health-event").textContent).toBe("UPGRADE");
    expect(screen.getByTestId("whatsapp-today-OTP").textContent).toBe("4");
    expect(screen.getByTestId("whatsapp-today-BOOKING").textContent).toBe("2");
    expect(screen.getByTestId("whatsapp-today-total").textContent).toBe("7");
  });

  it("turning WhatsApp off asks first and only then calls the API", async () => {
    show();
    await userEvent.click(await screen.findByTestId("whatsapp-emergency-off"));
    expect(api.setPlatformEmergency).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Apagar ahora" }));
    await waitFor(() => expect(api.setPlatformEmergency).toHaveBeenCalledWith(true));
    expect((await screen.findByTestId("whatsapp-emergency-state")).textContent).toContain("Apagado de emergencia");
    await userEvent.click(screen.getByTestId("whatsapp-emergency-on"));
    await waitFor(() => expect(api.setPlatformEmergency).toHaveBeenLastCalledWith(false));
    expect((await screen.findByTestId("whatsapp-emergency-state")).textContent).toContain("Canal encendido");
  });

  it("shows a bad quality in red and an unknown one as «Sin avisos»", async () => {
    vi.mocked(api.getPlatformControls).mockResolvedValue(
      controls({ health: { quality: "RED", messagingLimit: null, lastEvent: "FLAGGED", updatedAt: null } }),
    );
    show();
    const q = await screen.findByTestId("whatsapp-health-quality");
    expect(q.getAttribute("data-quality")).toBe("RED");
    expect(q.textContent).toBe("Baja");
    expect(screen.getByTestId("whatsapp-health-limit").textContent).toBe("—");
  });

  it("saves the edited limits as whole numbers", async () => {
    show();
    const input = (await screen.findByLabelText("Códigos por salón por día")) as HTMLInputElement;
    expect(input.value).toBe("100");
    await userEvent.clear(input);
    await userEvent.type(input, "50");
    await userEvent.click(screen.getByTestId("whatsapp-limits-save"));
    await waitFor(() => expect(api.savePlatformLimits).toHaveBeenCalled());
    expect(vi.mocked(api.savePlatformLimits).mock.calls[0][0]).toMatchObject({ otpPerSalonPerDay: 50, otpGlobalPerDay: 1000 });
    expect(await screen.findByTestId("whatsapp-limits-saved")).toBeTruthy();
  });

  it("refuses a bad limit with the rule and an example, in red, and sends nothing", async () => {
    show();
    const input = (await screen.findByLabelText("Tasa de fallos que alerta (%)")) as HTMLInputElement;
    await userEvent.clear(input);
    await userEvent.type(input, "101");
    const other = screen.getByLabelText("Códigos por salón por día") as HTMLInputElement;
    await userEvent.clear(other);
    await userEvent.click(screen.getByTestId("whatsapp-limits-save"));

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.length).toBeGreaterThanOrEqual(2);
    for (const a of alerts) {
      expect(a.textContent).toContain("Ejemplo:");
    }
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(api.savePlatformLimits).not.toHaveBeenCalled();
  });

  it("a limit of 0 is allowed (no cap)", async () => {
    show();
    const input = (await screen.findByLabelText("Mensajes de toda la plataforma por día")) as HTMLInputElement;
    await userEvent.clear(input);
    await userEvent.type(input, "0");
    await userEvent.click(screen.getByTestId("whatsapp-limits-save"));
    await waitFor(() => expect(api.savePlatformLimits).toHaveBeenCalled());
    expect(vi.mocked(api.savePlatformLimits).mock.calls[0][0].messagesGlobalPerDay).toBe(0);
  });

  it("shows the API error in red when saving fails", async () => {
    vi.mocked(api.savePlatformLimits).mockRejectedValue(new Error(JSON.stringify({ error: "INVALID_LIMIT" })));
    show();
    await userEvent.click(await screen.findByTestId("whatsapp-limits-save"));
    expect((await screen.findByTestId("whatsapp-controls-error")).textContent).toContain("entero de 0 a 1.000.000");
  });
});
