import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "../../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../../i18n";
import BookingSettingsPage from "./BookingSettingsPage";
import type { BookingCatalog, BookingSettings } from "../../api/bookingSettings";

const api = {
  getBookingSettings: vi.fn(),
  getBookingCatalog: vi.fn(),
  updateBookingSettings: vi.fn(),
  updateBookingCatalog: vi.fn(),
};
vi.mock("../../api/bookingSettings", () => ({
  getBookingSettings: (...a: unknown[]) => api.getBookingSettings(...a),
  getBookingCatalog: (...a: unknown[]) => api.getBookingCatalog(...a),
  updateBookingSettings: (...a: unknown[]) => api.updateBookingSettings(...a),
  updateBookingCatalog: (...a: unknown[]) => api.updateBookingCatalog(...a),
}));
vi.mock("../../hooks/useFeatureFlags", () => ({ useFeatureFlag: () => false }));

const base: BookingSettings = {
  slug: null,
  publicUrl: null,
  acceptingBookings: false,
  serverConfigured: true,
  readiness: { ready: false, missing: ["SLUG", "SERVICE", "PROFESSIONAL"] },
  welcomeMessage: null,
  showAddress: false,
  showPhone: false,
  minNoticeHours: 2,
  horizonDays: 30,
  stepMinutes: 30,
  maxFutureAppointments: 3,
  allowAnyProfessional: false,
  requireApproval: true,
  approvalExpiryHours: 4,
  cancelDeadlineHours: 12,
  cancelPolicyText: null,
  notifyEmail: null,
  defaultNotifyEmail: "contacto@salon.test",
  whatsapp: {
    available: false,
    platformConfigured: true,
    bookingConfirmations: false,
    reminders: false,
    replyButtons: false,
    showSalonPhone: false,
    salonPhoneAvailable: true,
    consentCount: 0,
    clientCount: 0,
  },
};

const catalog: BookingCatalog = {
  services: [
    { id: 1, name: "Corte", categoryName: "Pelo", durationMinutes: 30, bookable: false },
    { id: 2, name: "Tintura", categoryName: "Pelo", durationMinutes: 90, bookable: false },
  ],
  professionals: [{ id: 7, name: "Ana", bookable: false, serviceIds: [], hasSchedule: true }],
};

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <BookingSettingsPage />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

const ready: BookingSettings = {
  ...base,
  slug: "salon-bella",
  publicUrl: "https://app.test/r/salon-bella",
  readiness: { ready: true, missing: [] },
};

describe("BookingSettingsPage", () => {
  beforeEach(() => {
    void i18n.changeLanguage("en");
    Object.values(api).forEach((m) => m.mockReset());
    api.getBookingSettings.mockResolvedValue(base);
    api.getBookingCatalog.mockResolvedValue(catalog);
    api.updateBookingSettings.mockImplementation((c: object) => Promise.resolve({ ...base, ...c }));
    api.updateBookingCatalog.mockResolvedValue(catalog);
  });
  afterEach(() => cleanup());

  it("says what is missing and keeps bookings off until everything is there", async () => {
    renderPage();
    const missing = await screen.findByTestId("booking-missing");
    expect(within(missing).getByTestId("booking-missing-SLUG")).toBeTruthy();
    expect(within(missing).getByTestId("booking-missing-SERVICE")).toBeTruthy();
    expect(within(missing).getByTestId("booking-missing-PROFESSIONAL")).toBeTruthy();
    expect((screen.getByTestId("booking-accepting") as HTMLInputElement).disabled).toBe(true);
  });

  it("turns bookings on when the salon is ready", async () => {
    api.getBookingSettings.mockResolvedValue(ready);
    renderPage();
    const toggle = (await screen.findByTestId("booking-accepting")) as HTMLInputElement;
    expect(toggle.disabled).toBe(false);
    expect(screen.queryByTestId("booking-missing")).toBeNull();

    await userEvent.click(toggle);

    await waitFor(() => expect(api.updateBookingSettings).toHaveBeenCalledWith({ acceptingBookings: true }));
  });

  it("explains a refusal of the server when turning on fails, and reloads what is missing", async () => {
    api.getBookingSettings.mockResolvedValue(ready);
    api.updateBookingSettings.mockRejectedValue(new Error(JSON.stringify({ error: "BOOKING_NOT_READY" })));
    renderPage();
    await userEvent.click(await screen.findByTestId("booking-accepting"));
    expect((await screen.findByTestId("booking-accept-error")).textContent).toContain("Bookings cannot be accepted yet");
    expect(api.getBookingSettings.mock.calls.length).toBeGreaterThan(1);
  });

  it("warns when the server has no secret to sign links", async () => {
    api.getBookingSettings.mockResolvedValue({ ...ready, serverConfigured: false });
    renderPage();
    expect((await screen.findByTestId("booking-not-configured")).textContent).toContain("server setting is missing");
    expect((screen.getByTestId("booking-accepting") as HTMLInputElement).disabled).toBe(true);
  });

  it("shows the link, copies it and warns that changing the address breaks the old one", async () => {
    api.getBookingSettings.mockResolvedValue(ready);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    expect(((await screen.findByTestId("booking-url")) as HTMLInputElement).value).toBe("https://app.test/r/salon-bella");

    await userEvent.click(screen.getByTestId("booking-copy"));
    expect(writeText).toHaveBeenCalledWith("https://app.test/r/salon-bella");

    expect(screen.queryByTestId("booking-slug-change-warning")).toBeNull();
    const slug = screen.getByLabelText("Your page address");
    await userEvent.clear(slug);
    await userEvent.type(slug, "otro-nombre");
    expect(screen.getByTestId("booking-slug-change-warning")).toBeTruthy();
  });

  it("refuses an invalid address with the rule and an example, before calling the server", async () => {
    renderPage();
    const slug = await screen.findByLabelText("Your page address");
    await userEvent.type(slug, "Con Espacios");
    await userEvent.click(screen.getByTestId("booking-save"));

    const error = await screen.findByText(/must be 3 to 40 characters.*Example: salon-bella/);
    expect(error.getAttribute("role")).toBe("alert");
    expect(api.updateBookingSettings).not.toHaveBeenCalled();
  });

  it("shows the server's message when the address is already taken", async () => {
    api.updateBookingSettings.mockRejectedValue(new Error(JSON.stringify({ error: "BOOKING_SLUG_TAKEN" })));
    renderPage();
    await userEvent.type(await screen.findByLabelText("Your page address"), "ocupada");
    await userEvent.click(screen.getByTestId("booking-save"));
    expect(await screen.findByText(/already used by another salon/)).toBeTruthy();
  });

  it("validates the numbers, each with its limit and an example", async () => {
    renderPage();
    const minNotice = await screen.findByLabelText("Minimum notice (hours)");
    await userEvent.clear(minNotice);
    await userEvent.type(minNotice, "999");
    const horizon = screen.getByLabelText("How many days ahead (days)");
    await userEvent.clear(horizon);
    await userEvent.type(horizon, "abc");
    await userEvent.click(screen.getByTestId("booking-save"));

    expect(await screen.findByText(/between 0 and 168\. Example: 2/)).toBeTruthy();
    expect(screen.getByText(/between 1 and 365\. Example: 30/)).toBeTruthy();
    expect(api.updateBookingSettings).not.toHaveBeenCalled();
  });

  it("saves the rules, the approval and the policy as typed", async () => {
    renderPage();
    const welcome = await screen.findByLabelText("Welcome message (optional)");
    await userEvent.type(welcome, "Hola");
    await userEvent.selectOptions(screen.getByLabelText("Gap between times"), "15");
    await userEvent.click(screen.getByTestId("booking-approval-auto"));
    await userEvent.click(screen.getByTestId("booking-any-professional"));
    await userEvent.type(screen.getByLabelText("Cancellation policy (optional)"), "Avisá con tiempo");
    await userEvent.click(screen.getByTestId("booking-save"));

    await waitFor(() => expect(api.updateBookingSettings).toHaveBeenCalledTimes(1));
    expect(api.updateBookingSettings.mock.calls[0][0]).toMatchObject({
      welcomeMessage: "Hola",
      stepMinutes: 15,
      requireApproval: false,
      allowAnyProfessional: true,
      cancelPolicyText: "Avisá con tiempo",
      minNoticeHours: 2,
      horizonDays: 30,
      maxFutureAppointments: 3,
    });
    expect(api.updateBookingSettings.mock.calls[0][0]).not.toHaveProperty("slug"); // not changed
    expect(await screen.findByTestId("booking-saved")).toBeTruthy();
  });

  it("manual approval asks for the hours to answer; automatic does not", async () => {
    renderPage();
    expect(await screen.findByLabelText("Hours to answer before the request expires")).toBeTruthy();
    await userEvent.click(screen.getByTestId("booking-approval-auto"));
    expect(screen.queryByLabelText("Hours to answer before the request expires")).toBeNull();
  });

  // ── What is bookable ───────────────────────────────────────────────────────────────────────

  it("saves the bookable services and what each professional does", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("booking-service-1"));
    await userEvent.click(screen.getByTestId("booking-service-2"));
    await userEvent.click(screen.getByTestId("booking-pro-check-7"));
    await userEvent.click(screen.getByTestId("booking-pro-all-7")); // «All»
    await userEvent.click(screen.getByTestId("booking-catalog-save"));

    await waitFor(() => expect(api.updateBookingCatalog).toHaveBeenCalledTimes(1));
    expect(api.updateBookingCatalog.mock.calls[0][0]).toEqual({
      serviceIds: [1, 2],
      professionals: [{ id: 7, bookable: true, serviceIds: [1, 2] }],
    });
    expect(await screen.findByTestId("booking-catalog-saved")).toBeTruthy();
  });

  it("a service that is no longer offered is taken off the professional", async () => {
    api.getBookingCatalog.mockResolvedValue({
      services: catalog.services.map((s) => ({ ...s, bookable: true })),
      professionals: [{ id: 7, name: "Ana", bookable: true, serviceIds: [1, 2], hasSchedule: true }],
    });
    renderPage();
    await userEvent.click(await screen.findByTestId("booking-service-2")); // turn Tintura off
    await userEvent.click(screen.getByTestId("booking-catalog-save"));

    await waitFor(() => expect(api.updateBookingCatalog).toHaveBeenCalledTimes(1));
    expect(api.updateBookingCatalog.mock.calls[0][0]).toEqual({
      serviceIds: [1],
      professionals: [{ id: 7, bookable: true, serviceIds: [1] }],
    });
  });

  it("warns about a professional without working hours and shows the server's refusal", async () => {
    api.getBookingCatalog.mockResolvedValue({
      ...catalog,
      professionals: [{ id: 7, name: "Ana", bookable: false, serviceIds: [], hasSchedule: false }],
    });
    api.updateBookingCatalog.mockRejectedValue(new Error(JSON.stringify({ error: "BOOKING_PROFESSIONAL_NO_SERVICES" })));
    renderPage();
    expect(await screen.findByTestId("booking-pro-no-schedule-7")).toBeTruthy();
    await userEvent.click(screen.getByTestId("booking-pro-check-7"));
    await userEvent.click(screen.getByTestId("booking-catalog-save"));
    expect((await screen.findByTestId("booking-catalog-error")).textContent).toContain("at least one service");
  });

  // ── WhatsApp ───────────────────────────────────────────────────────────────────────────────

  it("hides the WhatsApp section without the flag", async () => {
    renderPage();
    await screen.findByTestId("booking-form");
    expect(screen.queryByTestId("booking-whatsapp")).toBeNull();
  });

  it("with the flag shows how many clients agreed, and saves the switches", async () => {
    api.getBookingSettings.mockResolvedValue({
      ...ready,
      whatsapp: { ...base.whatsapp, available: true, consentCount: 12, clientCount: 40 },
    });
    renderPage();
    expect((await screen.findByTestId("booking-whatsapp-consent")).textContent).toContain("12 of 40 clients");
    await userEvent.click(screen.getByTestId("booking-wa-reminders"));
    await userEvent.click(screen.getByTestId("booking-save"));

    await waitFor(() => expect(api.updateBookingSettings).toHaveBeenCalledTimes(1));
    expect(api.updateBookingSettings.mock.calls[0][0]).toMatchObject({
      waBookingConfirmations: false,
      waReminders: true,
      waReplyButtons: false,
      waShowSalonPhone: false,
    });
  });

  it("disables the section, with the reason, when the platform has no WhatsApp", async () => {
    api.getBookingSettings.mockResolvedValue({
      ...ready,
      whatsapp: { ...base.whatsapp, available: true, platformConfigured: false },
    });
    renderPage();
    expect((await screen.findByTestId("booking-whatsapp-unconfigured")).textContent).toContain("not set up on the platform");
    expect((screen.getByTestId("booking-wa-reminders") as HTMLInputElement).disabled).toBe(true);
    await userEvent.click(screen.getByTestId("booking-save"));
    await waitFor(() => expect(api.updateBookingSettings).toHaveBeenCalledTimes(1));
    expect(api.updateBookingSettings.mock.calls[0][0]).not.toHaveProperty("waReminders"); // never sent
  });

  it("the business phone in the messages needs a phone in the profile", async () => {
    api.getBookingSettings.mockResolvedValue({
      ...ready,
      whatsapp: { ...base.whatsapp, available: true, salonPhoneAvailable: false },
    });
    renderPage();
    const toggle = (await screen.findByTestId("booking-wa-showSalonPhone")) as HTMLInputElement;
    expect(toggle.disabled).toBe(true);
    expect(screen.getByText(/Enter the phone in Settings/)).toBeTruthy();
  });

  it("is translated to Spanish", async () => {
    void i18n.changeLanguage("es");
    renderPage();
    expect(await screen.findByText("Aceptar reservas")).toBeTruthy();
    expect(screen.getByText("Qué se reserva")).toBeTruthy();
  });
});
