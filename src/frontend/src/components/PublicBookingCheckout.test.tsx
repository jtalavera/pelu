import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import { PublicBookingError, type PublicBookingInfo, type PublicService, type PublicSlot } from "../api/publicBooking";
import { PublicBookingCheckout } from "./PublicBookingCheckout";

const otpMock = vi.fn();
const confirmMock = vi.fn();
vi.mock("../api/publicBooking", async () => {
  const actual = await vi.importActual<typeof import("../api/publicBooking")>("../api/publicBooking");
  return {
    ...actual,
    requestPublicOtp: (...a: unknown[]) => otpMock(...a),
    confirmPublicBooking: (...a: unknown[]) => confirmMock(...a),
  };
});

const slot: PublicSlot = {
  date: "2026-12-11",
  time: "10:00",
  startAt: "2026-12-11T13:00:00Z",
  professionalId: 11,
  professionalName: "Ana",
};
const service: PublicService = { id: 1, name: "Corte", professionals: [{ id: 11, name: "Ana" }] };
const info = (over: Partial<PublicBookingInfo> = {}): PublicBookingInfo => ({
  available: true,
  businessName: "Salón Bella",
  today: "2026-12-07",
  whatsappNotices: true,
  categories: [],
  ...over,
});

const onChangeSlot = vi.fn();
const onBack = vi.fn();
const onRestart = vi.fn();

function renderCheckout(i: PublicBookingInfo = info(), professionalId: number | null = 11) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <MemoryRouter>
        <PublicBookingCheckout
          slug="bella"
          info={i}
          service={service}
          slot={slot}
          professionalId={professionalId}
          onChangeSlot={onChangeSlot}
          onBack={onBack}
          onRestart={onRestart}
        />
        </MemoryRouter>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

async function fillDetails(
  over: { name?: string; phone?: string; document?: string; email?: string; optIn?: boolean; terms?: boolean } = {},
) {
  await userEvent.type(screen.getByTestId("public-booking-name-input"), over.name ?? "María Pérez");
  await userEvent.type(screen.getByTestId("public-booking-phone-input"), over.phone ?? "0981 123 456");
  await userEvent.type(screen.getByTestId("public-booking-document-input"), over.document ?? "4123456");
  if (over.email) await userEvent.type(screen.getByTestId("public-booking-email-input"), over.email);
  if (over.optIn) await userEvent.click(screen.getByTestId("public-booking-optin"));
  if (over.terms !== false) await userEvent.click(screen.getByTestId("public-booking-terms"));
}

async function reachCodeStep() {
  otpMock.mockResolvedValue({ available: true, channel: "WHATSAPP", expiresInSeconds: 600, resendAfterSeconds: 60 });
  renderCheckout();
  await fillDetails();
  await userEvent.click(screen.getByTestId("public-booking-send-code"));
  await screen.findByTestId("public-booking-code-step");
}

const booked = {
  available: true,
  status: "CONFIRMED",
  businessName: "Salón Bella",
  serviceName: "Corte",
  professionalName: "Ana",
  date: "2026-12-11",
  time: "10:00",
  startAt: "2026-12-11T13:00:00Z",
  endAt: "2026-12-11T14:00:00Z",
  address: "Av. Mcal. López 1234",
};

describe("PublicBookingCheckout", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
    otpMock.mockReset();
    confirmMock.mockReset();
    onChangeSlot.mockReset();
    onBack.mockReset();
    onRestart.mockReset();
  });
  afterEach(() => cleanup());

  it("shows the choice and refuses an incomplete form with the rule and an example", async () => {
    renderCheckout();
    expect(screen.getByTestId("public-booking-checkout-choice").textContent).toContain("Corte");
    await userEvent.click(screen.getByTestId("public-booking-send-code"));

    const alerts = screen.getAllByRole("alert").map((a) => a.textContent);
    expect(alerts.some((a) => a?.includes("nombre y apellido, ej.: María Pérez"))).toBe(true);
    expect(alerts.some((a) => a?.includes("0981 123 456"))).toBe(true);
    // HU-144: the CI or RUC is required, and the error says the rule with an example.
    expect(alerts.some((a) => a?.includes("CI o RUC") && a?.includes("80000005-6"))).toBe(true);
    expect(alerts.some((a) => a?.includes("Marcá la casilla"))).toBe(true);
    expect(otpMock).not.toHaveBeenCalled();
  });

  it("HU-144: a CI or RUC written with dots is accepted; one too short or with symbols is not", async () => {
    renderCheckout();
    await userEvent.type(screen.getByTestId("public-booking-name-input"), "María Pérez");
    await userEvent.type(screen.getByTestId("public-booking-phone-input"), "0981 123 456");
    await userEvent.click(screen.getByTestId("public-booking-terms"));
    for (const bad of ["12", "41@23"]) {
      await userEvent.clear(screen.getByTestId("public-booking-document-input"));
      await userEvent.type(screen.getByTestId("public-booking-document-input"), bad);
      await userEvent.click(screen.getByTestId("public-booking-send-code"));
      expect(screen.getByRole("alert").textContent).toContain("80000005-6");
      expect(otpMock).not.toHaveBeenCalled();
    }
    otpMock.mockResolvedValue({ available: true, channel: "WHATSAPP", expiresInSeconds: 600, resendAfterSeconds: 60 });
    await userEvent.clear(screen.getByTestId("public-booking-document-input"));
    await userEvent.type(screen.getByTestId("public-booking-document-input"), "4.123.456");
    await userEvent.click(screen.getByTestId("public-booking-send-code"));
    await screen.findByTestId("public-booking-code-input");
    expect(otpMock).toHaveBeenCalledTimes(1);
  });

  it("offers the WhatsApp consent box unticked, and only when the salon really sends WhatsApp", () => {
    renderCheckout(info({ whatsappNotices: true }));
    const box = screen.getByTestId("public-booking-optin") as HTMLInputElement;
    expect(box.checked).toBe(false);
    cleanup();
    renderCheckout(info({ whatsappNotices: false }));
    expect(screen.queryByTestId("public-booking-optin")).toBeNull();
  });

  it("shows the salon's cancellation policy when it has one", () => {
    renderCheckout(info({ cancelPolicyText: "Cancelá con 12 horas." }));
    expect(screen.getByTestId("public-booking-cancel-policy").textContent).toContain("Cancelá con 12 horas.");
  });

  it("asks for the code by WhatsApp with the data typed, and moves to the code step", async () => {
    await reachCodeStep();
    expect(otpMock).toHaveBeenCalledWith("bella", { phone: "0981 123 456", email: null, channel: "WHATSAPP", website: "" });
    expect(screen.getByTestId("public-booking-code-sent").textContent).toContain("por WhatsApp al 0981 123 456");
  });

  it("the email option makes the email required and asks for the code by email", async () => {
    otpMock.mockResolvedValue({ available: true, channel: "EMAIL", expiresInSeconds: 600, resendAfterSeconds: 60 });
    renderCheckout();
    await fillDetails();
    await userEvent.click(screen.getByTestId("public-booking-email-channel"));
    await userEvent.click(screen.getByTestId("public-booking-send-code"));
    expect(screen.getAllByRole("alert").some((a) => a.textContent?.includes("nombre@correo.com"))).toBe(true);
    expect(otpMock).not.toHaveBeenCalled();

    await userEvent.type(screen.getByTestId("public-booking-email-input"), "maria@correo.com");
    await userEvent.click(screen.getByTestId("public-booking-send-code"));
    await screen.findByTestId("public-booking-code-step");
    expect(otpMock.mock.calls[0][1]).toMatchObject({ channel: "EMAIL", email: "maria@correo.com" });
    expect(screen.getByTestId("public-booking-code-sent").textContent).toContain("maria@correo.com");
  });

  it("when WhatsApp cannot send, it goes back and offers the email without technical detail", async () => {
    otpMock.mockRejectedValue(new PublicBookingError(409, "OTP_CHANNEL_UNAVAILABLE"));
    renderCheckout();
    await fillDetails();
    await userEvent.click(screen.getByTestId("public-booking-send-code"));

    expect((await screen.findByTestId("public-booking-notice")).textContent).toContain("por email");
    expect((screen.getByTestId("public-booking-email-channel") as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByTestId("public-booking-code-step")).toBeNull();
    expect(screen.queryByText(/OTP_CHANNEL_UNAVAILABLE/)).toBeNull();
  });

  it("sends the honeypot as it is: empty for people", async () => {
    await reachCodeStep();
    expect(otpMock.mock.calls[0][1].website).toBe("");
    expect(screen.queryByTestId("public-booking-honeypot")).toBeNull(); // not on the code step
  });

  it("the honeypot is hidden from people and assistive technology", () => {
    renderCheckout();
    const input = screen.getByTestId("public-booking-honeypot");
    expect(input.closest("[aria-hidden='true']")).toBeTruthy();
    expect(input.getAttribute("tabindex")).toBe("-1");
    fireEvent.change(input, { target: { value: "robot" } });
    expect((input as HTMLInputElement).value).toBe("robot");
  });

  it("sends the ?c= origin of the address with the confirmation (RSV-10)", async () => {
    window.history.pushState({}, "", "/r/bella?c=instagram");
    try {
      confirmMock.mockResolvedValue(booked);
      otpMock.mockResolvedValue({ available: true, channel: "WHATSAPP", expiresInSeconds: 600, resendAfterSeconds: 60 });
      renderCheckout(info({ whatsappNotices: true }));
      await fillDetails({ email: "maria@correo.com", optIn: true });
      await userEvent.click(screen.getByTestId("public-booking-send-code"));
      await userEvent.type(await screen.findByTestId("public-booking-code-input"), "123456");
      await userEvent.click(screen.getByTestId("public-booking-confirm"));
      await screen.findByTestId("public-booking-done");
      expect(confirmMock.mock.calls[0][1].origin).toBe("instagram");
    } finally {
      window.history.pushState({}, "", "/");
    }
  });

  it("a code that is not 6 digits is refused before calling the server", async () => {
    await reachCodeStep();
    await userEvent.type(screen.getByTestId("public-booking-code-input"), "12ab3");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));
    expect(screen.getByRole("alert").textContent).toContain("6 dígitos");
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it("confirms with the code and the data, and shows the success screen with the calendar file", async () => {
    confirmMock.mockResolvedValue(booked);
    otpMock.mockResolvedValue({ available: true, channel: "WHATSAPP", expiresInSeconds: 600, resendAfterSeconds: 60 });
    renderCheckout(info({ whatsappNotices: true }));
    await fillDetails({ email: "maria@correo.com", optIn: true });
    await userEvent.click(screen.getByTestId("public-booking-send-code"));
    await userEvent.type(await screen.findByTestId("public-booking-code-input"), "123456");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));

    await screen.findByTestId("public-booking-done");
    expect(confirmMock.mock.calls[0][1]).toEqual({
      serviceId: 1,
      professionalId: 11,
      startAt: slot.startAt,
      fullName: "María Pérez",
      phone: "0981 123 456",
      document: "4123456",
      email: "maria@correo.com",
      note: null,
      whatsappOptIn: true,
      termsAccepted: true,
      code: "123456",
      website: "",
      origin: null, // the address had no ?c=
    });
    expect(screen.getByTestId("public-booking-done-title").textContent).toContain("confirmado");
    expect(screen.getByTestId("public-booking-done-status").textContent).toBe("Confirmado");
    expect(screen.getByTestId("public-booking-done-when").textContent).toContain("10:00");
    expect(screen.getByTestId("public-booking-done-address").textContent).toContain("Av. Mcal. López 1234");
    const ics = screen.getByTestId("public-booking-ics") as HTMLAnchorElement;
    expect(ics.getAttribute("download")).toBe("turno.ics");
    const file = decodeURIComponent(ics.getAttribute("href")!.replace("data:text/calendar;charset=utf-8,", ""));
    expect(file).toContain("DTSTART:20261211T130000Z");
    expect(file).toContain("DTEND:20261211T140000Z");
    expect(file).toContain("LOCATION:Av. Mcal. López 1234");
    expect(screen.getByTestId("public-booking-save-notice").textContent).toContain("Guardá estos datos");
    expect(screen.getByTestId("public-booking-save-notice").textContent).toContain("maria@correo.com");
  });

  it("the success screen shows the link of the turno, visible and copyable, and opens it in the app", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    confirmMock.mockResolvedValue({ ...booked, manageUrl: "https://app.example.com/r/bella/turno/abc.123" });
    await reachCodeStep();
    await userEvent.type(screen.getByTestId("public-booking-code-input"), "123456");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));

    expect((await screen.findByTestId("public-booking-manage-link")).textContent).toBe("https://app.example.com/r/bella/turno/abc.123");
    const notice = screen.getByTestId("public-booking-save-notice").textContent ?? "";
    expect(notice).toContain("Guardá este enlace");
    expect(notice).toContain("Es la única forma de ver o cambiar tu turno"); // no email, no consent
    await userEvent.click(screen.getByTestId("public-booking-copy-link"));
    expect(writeText).toHaveBeenCalledWith("https://app.example.com/r/bella/turno/abc.123");
    expect((await screen.findByTestId("public-booking-copied")).textContent).toBe("¡Enlace copiado!");
    expect(screen.getByTestId("public-booking-open-manage").getAttribute("href")).toBe("/r/bella/turno/abc.123");
  });

  it("with an email the link is not presented as the only way", async () => {
    confirmMock.mockResolvedValue({ ...booked, manageUrl: "https://app.example.com/r/bella/turno/abc.123" });
    otpMock.mockResolvedValue({ available: true, channel: "WHATSAPP", expiresInSeconds: 600, resendAfterSeconds: 60 });
    renderCheckout();
    await fillDetails({ email: "maria@correo.com" });
    await userEvent.click(screen.getByTestId("public-booking-send-code"));
    await userEvent.type(await screen.findByTestId("public-booking-code-input"), "123456");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));
    const notice = (await screen.findByTestId("public-booking-save-notice")).textContent ?? "";
    expect(notice).toContain("Con este enlace podés ver, cambiar o cancelar tu turno");
    expect(notice).not.toContain("única forma");
  });

  it("a request that waits for the salon says so", async () => {
    confirmMock.mockResolvedValue({ ...booked, status: "PENDING" });
    await reachCodeStep();
    await userEvent.type(screen.getByTestId("public-booking-code-input"), "123456");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));
    expect((await screen.findByTestId("public-booking-done-status")).textContent).toBe("Pendiente de aprobación");
    expect(screen.getByTestId("public-booking-done-title").textContent).toContain("Recibimos tu solicitud");
  });

  it("the success screen shows the progress steps and the date block of the turno", async () => {
    confirmMock.mockResolvedValue({ ...booked, status: "PENDING" });
    await reachCodeStep();
    await userEvent.type(screen.getByTestId("public-booking-code-input"), "123456");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));
    const steps = await screen.findByTestId("public-booking-done-steps");
    const items = Array.from(steps.querySelectorAll("li"));
    expect(items.map((li) => li.textContent)).toEqual(["Solicitud enviada", "Pendiente de aprobación", "Confirmado"]);
    expect(items[1].getAttribute("aria-current")).toBe("step"); // waiting for the salon
    expect(items[0].getAttribute("aria-current")).toBeNull();
    const details = screen.getByTestId("public-booking-done-details").textContent ?? "";
    expect(details).toMatch(/\b11\b/); // the day of 2026-12-11 on the date block
  });

  it("a confirmed turno shows every step as done", async () => {
    confirmMock.mockResolvedValue(booked);
    await reachCodeStep();
    await userEvent.type(screen.getByTestId("public-booking-code-input"), "123456");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));
    const steps = await screen.findByTestId("public-booking-done-steps");
    expect(steps.querySelector("[aria-current]")).toBeNull();
    expect(screen.getByTestId("public-booking-done-status").textContent).toBe("Confirmado");
  });

  it("without email or consent, the screen promises no message and says to keep the data", async () => {
    confirmMock.mockResolvedValue(booked);
    await reachCodeStep();
    await userEvent.type(screen.getByTestId("public-booking-code-input"), "123456");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));
    const notice = (await screen.findByTestId("public-booking-save-notice")).textContent ?? "";
    expect(notice).toContain("No vas a recibir ningún mensaje");
    expect(notice).toContain("Guardá estos datos");
  });

  it("an incomplete answer (the decoy of the honeypot) still ends on a screen, without breaking", async () => {
    confirmMock.mockResolvedValue({ available: true, status: "PENDING" });
    await reachCodeStep();
    await userEvent.type(screen.getByTestId("public-booking-code-input"), "123456");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));
    expect(await screen.findByTestId("public-booking-done")).toBeTruthy();
    expect(screen.queryByTestId("public-booking-ics")).toBeNull(); // nothing to put in a calendar
  });

  it("shows the translated error of a wrong code and keeps the person on the code step", async () => {
    confirmMock.mockRejectedValue(new PublicBookingError(400, "OTP_INVALID"));
    await reachCodeStep();
    await userEvent.type(screen.getByTestId("public-booking-code-input"), "000000");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));
    expect((await screen.findByTestId("public-booking-error")).textContent).toContain("El código no es correcto");
    expect(screen.getByTestId("public-booking-code-step")).toBeTruthy();
  });

  it("a lost time offers the closest ones, and taking one confirms it with the same code", async () => {
    const alt: PublicSlot = { ...slot, time: "10:30", startAt: "2026-12-11T13:30:00Z" };
    confirmMock.mockRejectedValueOnce(new PublicBookingError(409, "SLOT_NO_LONGER_AVAILABLE", [alt, { ...alt, time: "11:00", startAt: "2026-12-11T14:00:00Z" }]));
    confirmMock.mockResolvedValueOnce({ ...booked, time: "10:30", startAt: alt.startAt });
    await reachCodeStep();
    await userEvent.type(screen.getByTestId("public-booking-code-input"), "123456");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));

    expect((await screen.findByTestId("public-booking-slot-lost")).textContent).toContain("ya no está disponible");
    await userEvent.click(screen.getByTestId("public-booking-alternative-0"));

    await screen.findByTestId("public-booking-done");
    expect(onChangeSlot).toHaveBeenCalledWith(alt);
    expect(confirmMock.mock.calls[1][1]).toMatchObject({ startAt: alt.startAt, code: "123456" });
  });

  it("the resend button waits, and says how long", async () => {
    await reachCodeStep();
    const resend = screen.getByTestId("public-booking-resend") as HTMLButtonElement;
    expect(resend.disabled).toBe(true);
    expect(resend.textContent).toContain("Podés pedir otro código en");
  });

  it("«Cualquiera» sends no professional", async () => {
    confirmMock.mockResolvedValue(booked);
    otpMock.mockResolvedValue({ available: true, channel: "WHATSAPP", expiresInSeconds: 600, resendAfterSeconds: 60 });
    renderCheckout(info(), null);
    await fillDetails();
    await userEvent.click(screen.getByTestId("public-booking-send-code"));
    await userEvent.type(await screen.findByTestId("public-booking-code-input"), "123456");
    await userEvent.click(screen.getByTestId("public-booking-confirm"));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(confirmMock.mock.calls[0][1].professionalId).toBeNull();
  });

  it("is translated to English", async () => {
    void i18n.changeLanguage("en");
    renderCheckout();
    expect(screen.getByText("5. Your details")).toBeTruthy();
    await userEvent.click(screen.getByTestId("public-booking-send-code"));
    expect(screen.getAllByRole("alert").some((a) => a.textContent?.includes("Maria Perez"))).toBe(true);
  });
});
