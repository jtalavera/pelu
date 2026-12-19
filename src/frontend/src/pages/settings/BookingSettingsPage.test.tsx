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

/** The panel of a tab is only visible while its tab is selected. */
async function openTab(name: "catalog" | "rules" | "presentation" | "whatsapp" | "share") {
  await userEvent.click(await screen.findByTestId(`booking-tab-${name}`));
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

  it("shows the address read-only, and copies and opens the link", async () => {
    api.getBookingSettings.mockResolvedValue({ ...ready, acceptingBookings: true });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    expect(((await screen.findByTestId("booking-open")) as HTMLAnchorElement).href).toBe("https://app.test/r/salon-bella");
    // The address is plain text for the salon: there is no field to edit it.
    expect(screen.getByTestId("booking-slug").textContent).toContain("salon-bella");
    expect(screen.queryByLabelText("Your page address")).toBeNull();
    expect(screen.queryByRole("textbox", { name: /address/i })).toBeNull();
    expect(screen.getByText(/Flowbit sets your page address/)).toBeTruthy();

    await userEvent.click(screen.getByTestId("booking-copy"));
    expect(writeText).toHaveBeenCalledWith("https://app.test/r/salon-bella");
  });

  it("says the address has not been assigned yet, without offering to type one", async () => {
    renderPage();
    expect((await screen.findByTestId("booking-slug-unset")).textContent).toContain("Ask Flowbit to set it up");
    expect(screen.queryByTestId("booking-slug")).toBeNull();
    expect(screen.queryByTestId("booking-copy")).toBeNull();
    expect(screen.queryByTestId("booking-open")).toBeNull();
  });

  it("validates the numbers, each with its limit and an example", async () => {
    renderPage();
    await openTab("rules");
    const minNotice = await screen.findByLabelText("Minimum notice");
    await userEvent.clear(minNotice);
    await userEvent.type(minNotice, "999");
    const horizon = screen.getByLabelText("How many days ahead");
    await userEvent.clear(horizon);
    await userEvent.type(horizon, "abc");
    await userEvent.click(screen.getByTestId("booking-save"));

    expect(await screen.findByText(/between 0 and 168\. Example: 2/)).toBeTruthy();
    expect(screen.getByText(/between 1 and 365\. Example: 30/)).toBeTruthy();
    expect(api.updateBookingSettings).not.toHaveBeenCalled();
  });

  it("saves the rules, the approval and the policy as typed", async () => {
    renderPage();
    await openTab("presentation");
    await userEvent.type(await screen.findByLabelText("Welcome message (optional)"), "Hola");
    await openTab("rules");
    await userEvent.click(screen.getByTestId("booking-step-minutes-15"));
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
    await openTab("rules");
    expect(await screen.findByLabelText("Time to answer")).toBeTruthy();
    await userEvent.click(screen.getByTestId("booking-approval-auto"));
    expect(screen.queryByLabelText("Time to answer")).toBeNull();
  });

  // ── What is bookable ───────────────────────────────────────────────────────────────────────

  it("saves the bookable services and what each professional does", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("booking-service-1"));
    await userEvent.click(screen.getByTestId("booking-service-2"));
    await userEvent.click(screen.getByTestId("booking-catalog-tab-professionals"));
    await userEvent.click(screen.getByTestId("booking-pro-check-7"));
    await userEvent.click(screen.getByTestId("booking-pro-all-7")); // «All»
    await userEvent.click(screen.getByTestId("booking-save"));

    await waitFor(() => expect(api.updateBookingCatalog).toHaveBeenCalledTimes(1));
    expect(api.updateBookingCatalog.mock.calls[0][0]).toEqual({
      serviceIds: [1, 2],
      professionals: [{ id: 7, bookable: true, serviceIds: [1, 2] }],
    });
    expect(await screen.findByTestId("booking-saved")).toBeTruthy();
  });

  it("a service that is no longer offered is taken off the professional", async () => {
    api.getBookingCatalog.mockResolvedValue({
      services: catalog.services.map((s) => ({ ...s, bookable: true })),
      professionals: [{ id: 7, name: "Ana", bookable: true, serviceIds: [1, 2], hasSchedule: true }],
    });
    renderPage();
    await userEvent.click(await screen.findByTestId("booking-service-2")); // turn Tintura off
    await userEvent.click(screen.getByTestId("booking-save"));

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
    await userEvent.click(await screen.findByTestId("booking-catalog-tab-professionals"));
    expect(await screen.findByTestId("booking-pro-no-schedule-7")).toBeTruthy();
    await userEvent.click(screen.getByTestId("booking-pro-check-7"));
    await userEvent.click(screen.getByTestId("booking-save"));
    expect((await screen.findByTestId("booking-catalog-error")).textContent).toContain("at least one service");
    expect(api.updateBookingSettings).not.toHaveBeenCalled(); // nothing else is saved behind a refusal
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
    await openTab("whatsapp");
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
    await openTab("whatsapp");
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
    await openTab("whatsapp");
    const toggle = (await screen.findByTestId("booking-wa-showSalonPhone")) as HTMLInputElement;
    expect(toggle.disabled).toBe(true);
    expect(screen.getByText(/Enter the phone in Settings/)).toBeTruthy();
  });

  // ── Tabs and the single save bar ───────────────────────────────────────────────────────────

  it("shows one topic at a time and keeps the status and the address above the tabs", async () => {
    renderPage();
    expect(await screen.findByTestId("booking-accepting")).toBeTruthy();
    expect(screen.getByTestId("booking-link-section")).toBeTruthy();

    const tabs = within(screen.getByRole("tablist", { name: "Booking sections" })).getAllByRole("tab");
    // No WhatsApp (flag off) and no «Share» (no address yet).
    expect(tabs.map((t) => t.textContent)).toEqual(["What can be booked", "Rules", "Presentation and notices"]);
    expect(screen.getByRole("tab", { name: "What can be booked" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel", { name: "What can be booked" })).toBeTruthy();
    expect(screen.queryByRole("tabpanel", { name: "Rules" })).toBeNull(); // hidden panels are not exposed

    await openTab("rules");
    expect(screen.getByRole("tabpanel", { name: "Rules" })).toBeTruthy();
    expect(screen.queryByRole("tabpanel", { name: "What can be booked" })).toBeNull();
  });

  it("adds «Share» once the salon has its address and «WhatsApp» when it is available", async () => {
    api.getBookingSettings.mockResolvedValue({ ...ready, whatsapp: { ...base.whatsapp, available: true } });
    renderPage();
    await screen.findByTestId("booking-tab-share");
    const names = within(screen.getByRole("tablist", { name: "Booking sections" }))
      .getAllByRole("tab")
      .map((t) => t.textContent);
    expect(names).toEqual(["What can be booked", "Rules", "Presentation and notices", "WhatsApp", "Share"]);
  });

  it("says when there are unsaved changes and «Discard» brings the saved values back, in every tab", async () => {
    renderPage();
    await openTab("rules");
    expect(screen.queryByTestId("booking-unsaved")).toBeNull();
    expect((screen.getByTestId("booking-discard") as HTMLButtonElement).disabled).toBe(true);

    const horizon = screen.getByLabelText("How many days ahead") as HTMLInputElement;
    await userEvent.clear(horizon);
    await userEvent.type(horizon, "90");
    await userEvent.click(screen.getByTestId("booking-service-1")); // and in another tab
    expect(screen.getByTestId("booking-unsaved").textContent).toContain("unsaved changes");

    await userEvent.click(screen.getByTestId("booking-discard"));
    expect(screen.queryByTestId("booking-unsaved")).toBeNull();
    expect((screen.getByLabelText("How many days ahead") as HTMLInputElement).value).toBe("30");
    expect((screen.getByTestId("booking-service-1") as HTMLInputElement).checked).toBe(false);
    expect(api.updateBookingSettings).not.toHaveBeenCalled();
  });

  it("one save sends what is bookable first and then the rest, and says it was saved", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("booking-service-1"));
    await userEvent.click(screen.getByTestId("booking-catalog-tab-professionals"));
    await userEvent.click(screen.getByTestId("booking-pro-check-7"));
    await userEvent.click(screen.getByTestId("booking-pro-all-7"));
    await openTab("rules");
    const horizon = screen.getByLabelText("How many days ahead");
    await userEvent.clear(horizon);
    await userEvent.type(horizon, "90");
    await userEvent.click(screen.getByTestId("booking-save"));

    await waitFor(() => expect(api.updateBookingSettings).toHaveBeenCalledTimes(1));
    expect(api.updateBookingCatalog).toHaveBeenCalledTimes(1);
    expect(api.updateBookingCatalog.mock.invocationCallOrder[0]).toBeLessThan(api.updateBookingSettings.mock.invocationCallOrder[0]);
    expect(api.updateBookingSettings.mock.calls[0][0]).toMatchObject({ horizonDays: 90 });
    expect((await screen.findByTestId("booking-saved")).textContent).toContain("Changes saved");
    expect(screen.queryByTestId("booking-unsaved")).toBeNull();
  });

  it("opens the tab of the field with an error, and marks it", async () => {
    renderPage();
    await openTab("presentation");
    await userEvent.type(screen.getByLabelText("Email for booking notices"), "no-es-un-email");
    await openTab("catalog");
    await userEvent.click(screen.getByTestId("booking-save"));

    expect(await screen.findByRole("tabpanel", { name: /Presentation and notices/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Presentation and notices/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("booking-tab-presentation").textContent).toContain("has errors");
    expect(api.updateBookingSettings).not.toHaveBeenCalled();
    expect(api.updateBookingCatalog).not.toHaveBeenCalled();
  });

  it("is translated to Spanish", async () => {
    void i18n.changeLanguage("es");
    renderPage();
    expect(await screen.findByText("Aceptar reservas")).toBeTruthy();
    expect(screen.getByText("Qué se reserva")).toBeTruthy();
  });

  // ── HU-88: the status card (closed with steps / ready / open) ──

  it("closed and incomplete: the switch is the title, locked, and each pending step has its button", async () => {
    renderPage();
    const card = await screen.findByTestId("booking-summary");
    expect(card.getAttribute("data-view")).toBe("incomplete");
    // HU-97: the same skeleton as when it is open — the switch is the title, no headline, no progress bar, no tiles.
    expect(within(card).getByRole("heading", { name: "Accept bookings" })).toBeTruthy();
    expect(within(card).getByTestId("booking-hint").textContent).toBe("Turns on once the steps that are left are done.");
    expect(within(card).queryByRole("progressbar")).toBeNull();
    expect(within(card).queryByTestId("booking-switch-box")).toBeNull();
    expect((within(card).getByLabelText("Accept bookings") as HTMLInputElement).disabled).toBe(true);
    expect(within(card).getByTestId("booking-step-services").textContent).toBe("Mark services");
    expect(within(card).getByTestId("booking-step-professionals").textContent).toBe("Choose professionals");
    expect(within(card).getByText("Flowbit does this")).toBeTruthy();
    expect(within(card).getByText("Services: still to mark")).toBeTruthy();
  });

  it("keeps showing what is done (✓) and what is left («!») in the same line", async () => {
    api.getBookingSettings.mockResolvedValue({ ...base, slug: "salon-bella", publicUrl: "https://app.test/r/salon-bella", readiness: { ready: false, missing: ["PROFESSIONAL"] } });
    api.getBookingCatalog.mockResolvedValue({ ...catalog, services: catalog.services.map((s) => ({ ...s, bookable: s.id === 1 })) });
    renderPage();
    const card = await screen.findByTestId("booking-summary");
    expect(within(card).getByTestId("booking-done-SERVICE").textContent).toContain("1 of 2 services");
    expect(within(card).getByTestId("booking-done-SLUG")).toBeTruthy();
    expect(within(card).getByTestId("booking-missing-PROFESSIONAL").textContent).toContain("Professionals: still to choose");
    expect(within(card).queryByTestId("booking-step-services")).toBeNull();
    expect(within(card).getByTestId("booking-step-professionals")).toBeTruthy();
  });

  it("with everything done and the page closed, says it is ready, the switch is enabled and the link is dimmed and disabled", async () => {
    api.getBookingSettings.mockResolvedValue(ready);
    renderPage();
    const card = await screen.findByTestId("booking-summary");
    expect(card.getAttribute("data-view")).toBe("ready");
    expect(within(card).getByTestId("booking-hint").textContent).toBe("All set: turn it on and your clients can book from your link.");
    expect(within(card).queryByRole("progressbar")).toBeNull();
    expect((within(card).getByLabelText("Accept bookings") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByTestId("booking-accepting") as HTMLInputElement).disabled).toBe(false);
    for (const code of ["SLUG", "SERVICE", "PROFESSIONAL"]) expect(within(card).getByTestId(`booking-done-${code}`)).toBeTruthy();
    // The link is there but not live: its buttons are disabled until the page opens.
    expect(within(card).getByTestId("booking-slug").textContent).toContain("salon-bella");
    expect(within(card).getByTestId("booking-link-section").getAttribute("data-live")).toBe("false");
    expect((within(card).getByTestId("booking-copy") as HTMLButtonElement).disabled).toBe(true);
    expect((within(card).getByTestId("booking-share-open") as HTMLButtonElement).disabled).toBe(true);
    expect(within(card).getByTestId("booking-open").getAttribute("aria-disabled")).toBe("true");
    expect(within(card).getByTestId("booking-open").getAttribute("href")).toBeNull();
  });

  it("open: shows the link with copy, open and share, and the chips of what is set up", async () => {
    api.getBookingSettings.mockResolvedValue({ ...ready, acceptingBookings: true });
    renderPage();
    const card = await screen.findByTestId("booking-summary");
    expect(card.getAttribute("data-view")).toBe("open");
    // HU-94: the switch is the title; no «Open / Closed» tag and no «Your page is open» headline.
    expect(within(card).getByRole("heading", { name: "Accept bookings" })).toBeTruthy();
    expect(within(card).getByText("Clients can book from your link.")).toBeTruthy();
    expect(within(card).queryByTestId("booking-status")).toBeNull();
    expect((within(card).getByLabelText("Accept bookings") as HTMLInputElement).checked).toBe(true);
    expect(within(card).getByTestId("booking-copy")).toBeTruthy();
    expect(within(card).getByTestId("booking-open").getAttribute("href")).toBe("https://app.test/r/salon-bella");
    expect((within(card).getByTestId("booking-copy") as HTMLButtonElement).disabled).toBe(false);
    expect(within(card).getByTestId("booking-link-section").getAttribute("data-live")).toBe("true");
    expect(within(card).getByTestId("booking-open-summary").textContent).toContain("Address");

    await userEvent.click(within(card).getByTestId("booking-share-open"));
    expect(screen.getByTestId("booking-tab-share").getAttribute("aria-selected")).toBe("true");
  });

  it("the step buttons open the section where each step is solved", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("booking-step-professionals"));
    expect(screen.getByTestId("booking-tab-catalog").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("booking-catalog-tab-professionals").getAttribute("aria-selected")).toBe("true");

    await userEvent.click(screen.getByTestId("booking-step-services"));
    expect(screen.getByTestId("booking-catalog-tab-services").getAttribute("aria-selected")).toBe("true");
  });
});
