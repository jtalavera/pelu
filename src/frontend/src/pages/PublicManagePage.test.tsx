import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import { PublicBookingError, type PublicManageView, type PublicSlot } from "../api/publicBooking";
import PublicManagePage from "./PublicManagePage";

const viewMock = vi.fn();
const cancelMock = vi.fn();
const daysMock = vi.fn();
const dayMock = vi.fn();
const moveMock = vi.fn();
vi.mock("../api/publicBooking", async () => {
  const actual = await vi.importActual<typeof import("../api/publicBooking")>("../api/publicBooking");
  return {
    ...actual,
    fetchManageView: (...a: unknown[]) => viewMock(...a),
    cancelManaged: (...a: unknown[]) => cancelMock(...a),
    fetchManageDays: (...a: unknown[]) => daysMock(...a),
    fetchManageDay: (...a: unknown[]) => dayMock(...a),
    rescheduleManaged: (...a: unknown[]) => moveMock(...a),
  };
});

const slot = (date: string, time: string): PublicSlot => ({
  date,
  time,
  startAt: `${date}T${time}:00Z`,
  professionalId: 11,
  professionalName: "Ana",
});

const view = (over: Partial<PublicManageView> = {}): PublicManageView => ({
  available: true,
  status: "CONFIRMED",
  businessName: "Salón Bella",
  serviceName: "Corte",
  professionalName: "Ana",
  date: "2026-12-11",
  time: "10:00",
  startAt: "2026-12-11T13:00:00Z",
  endAt: "2026-12-11T13:30:00Z",
  canCancel: true,
  canReschedule: true,
  deadline: "2026-12-11T11:00:00Z",
  today: "2026-12-07",
  horizonDays: 30,
  ...over,
});

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}

function renderAt(path = "/r/bella/turno/abc.123") {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[path]}>
          <Where />
          <Routes>
            <Route path="/r/:slug/turno/:token" element={<PublicManagePage />} />
            <Route path="/r/:slug" element={<span data-testid="booking-page" />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("PublicManagePage", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
    for (const m of [viewMock, cancelMock, daysMock, dayMock, moveMock]) m.mockReset();
    viewMock.mockResolvedValue(view());
    daysMock.mockResolvedValue({
      available: true,
      days: [
        { date: "2026-12-07", freeSlots: 0 },
        { date: "2026-12-08", freeSlots: 3 },
      ],
    });
    dayMock.mockResolvedValue({ available: true, date: "2026-12-08", slots: [slot("2026-12-08", "09:00"), slot("2026-12-08", "09:30")] });
  });
  afterEach(() => cleanup());

  it("shows only that turno, its status and the deadline, asking the API with the link's token", async () => {
    viewMock.mockResolvedValue(view({ address: "Av. Mcal. López 1234", cancelPolicyText: "Cancelá con 2 horas." }));
    renderAt();
    expect((await screen.findByTestId("public-manage-summary")).textContent).toContain("Corte");
    expect(viewMock).toHaveBeenCalledWith("bella", "abc.123", expect.anything());
    expect(screen.getByTestId("public-manage-status").textContent).toBe("Confirmado");
    expect(screen.getByTestId("public-manage-when").textContent).toContain("10:00");
    expect(screen.getByTestId("public-manage-address").textContent).toContain("Av. Mcal. López 1234");
    expect(screen.getByTestId("public-manage-policy").textContent).toContain("Cancelá con 2 horas.");
    expect(screen.getByTestId("public-manage-deadline").textContent).toContain("Podés cambiarlo o cancelarlo hasta el");
    expect(screen.getByTestId("public-manage-move")).toBeTruthy();
    expect(screen.getByTestId("public-manage-cancel")).toBeTruthy();
  });

  it("a request waiting for the salon says so", async () => {
    viewMock.mockResolvedValue(view({ status: "PENDING" }));
    renderAt();
    expect((await screen.findByTestId("public-manage-status")).textContent).toBe("Pendiente de aprobación");
  });

  it("every bad link shows the same page, with a way to book again", async () => {
    viewMock.mockRejectedValue(new PublicBookingError(404, "MANAGE_LINK_NOT_FOUND"));
    renderAt();
    expect((await screen.findByTestId("public-manage-gone")).textContent).toContain("Este enlace ya no sirve");
    expect(screen.queryByTestId("public-manage-ready")).toBeNull();
    expect(screen.getByTestId("public-manage-book-again").getAttribute("href")).toBe("/r/bella");
  });

  it("a salon that is not open shows the neutral page", async () => {
    viewMock.mockResolvedValue({ available: false });
    renderAt();
    expect((await screen.findByTestId("public-booking-unavailable")).textContent).toContain("Este enlace no está disponible");
  });

  it("offers a retry when the page cannot be loaded", async () => {
    viewMock.mockRejectedValueOnce(new PublicBookingError(500, null));
    renderAt();
    expect((await screen.findByRole("alert")).textContent).toContain("No pudimos cargar la página");
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByTestId("public-manage-ready")).toBeTruthy();
  });

  it("after the deadline it says so, with the salon's phone, and offers no action", async () => {
    viewMock.mockResolvedValue(view({ canCancel: false, canReschedule: false, phone: "0981 123 456" }));
    renderAt();
    expect((await screen.findByTestId("public-manage-late")).textContent).toContain("Ya pasó el plazo");
    expect(screen.getByTestId("public-manage-late-phone").textContent).toContain("0981 123 456");
    expect(screen.queryByTestId("public-manage-cancel")).toBeNull();
    expect(screen.queryByTestId("public-manage-move")).toBeNull();
  });

  it("a turno that cannot be moved can still be cancelled, and says why moving is not offered", async () => {
    viewMock.mockResolvedValue(view({ canReschedule: false }));
    renderAt();
    await screen.findByTestId("public-manage-ready");
    expect(screen.queryByTestId("public-manage-move")).toBeNull();
    expect(screen.getByTestId("public-manage-cancel")).toBeTruthy();
    expect(screen.getByTestId("public-manage-no-move").textContent).toContain("solo se puede cancelar");
  });

  // ── Cancel ───────────────────────────────────────────────────────────────────────────────

  it("cancels with an optional reason, and ends on the cancelled page", async () => {
    cancelMock.mockResolvedValue({ available: true, status: "CANCELLED", serviceName: "Corte", date: "2026-12-11", time: "10:00" });
    renderAt();
    await userEvent.click(await screen.findByTestId("public-manage-cancel"));
    await userEvent.type(screen.getByTestId("public-manage-reason"), "Me surgió algo");
    await userEvent.click(screen.getByTestId("public-manage-confirm-cancel"));

    expect(await screen.findByTestId("public-manage-cancelled")).toBeTruthy();
    expect(cancelMock).toHaveBeenCalledWith("bella", "abc.123", "Me surgió algo");
    expect(screen.getByTestId("public-manage-cancelled").textContent).toContain("Corte");
    expect(screen.getByTestId("public-manage-book-again")).toBeTruthy();
  });

  it("the reason can be left empty, and keeping the turno changes nothing", async () => {
    cancelMock.mockResolvedValue({ available: true, status: "CANCELLED", serviceName: "Corte", date: "2026-12-11", time: "10:00" });
    renderAt();
    await userEvent.click(await screen.findByTestId("public-manage-cancel"));
    await userEvent.click(screen.getByTestId("public-manage-keep"));
    expect(screen.queryByTestId("public-manage-cancel-panel")).toBeNull();
    expect(cancelMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByTestId("public-manage-cancel"));
    await userEvent.click(screen.getByTestId("public-manage-confirm-cancel"));
    await screen.findByTestId("public-manage-cancelled");
    expect(cancelMock).toHaveBeenCalledWith("bella", "abc.123", null);
  });

  it("a reason over 200 characters is refused with the rule", async () => {
    renderAt();
    await userEvent.click(await screen.findByTestId("public-manage-cancel"));
    await userEvent.click(screen.getByTestId("public-manage-reason"));
    await userEvent.paste("x".repeat(201));
    expect(screen.getAllByRole("alert").some((a) => a.textContent?.includes("hasta 200 caracteres"))).toBe(true);
    expect((screen.getByTestId("public-manage-confirm-cancel") as HTMLButtonElement).disabled).toBe(true);
  });

  it("when the deadline passed meanwhile, the translated error is shown and the turno stays", async () => {
    cancelMock.mockRejectedValue(new PublicBookingError(409, "MANAGE_DEADLINE_PASSED"));
    renderAt();
    await userEvent.click(await screen.findByTestId("public-manage-cancel"));
    await userEvent.click(screen.getByTestId("public-manage-confirm-cancel"));
    expect((await screen.findByTestId("public-manage-error")).textContent).toContain("plazo");
    expect(screen.getByTestId("public-manage-cancel-panel")).toBeTruthy();
  });

  // ── Move ─────────────────────────────────────────────────────────────────────────────────

  it("moves the turno: days from the salon's today, the times of a day, and the new link", async () => {
    moveMock.mockResolvedValue({
      available: true,
      status: "CONFIRMED",
      serviceName: "Corte",
      date: "2026-12-08",
      time: "09:30",
      manageUrl: "https://app.example.com/r/bella/turno/new.456",
    });
    renderAt();
    await userEvent.click(await screen.findByTestId("public-manage-move"));
    await waitFor(() => expect(daysMock).toHaveBeenCalled());
    expect(daysMock.mock.calls[0][2]).toEqual({ from: "2026-12-07", to: "2026-12-20" });
    expect((await screen.findByTestId("public-manage-day-2026-12-07") as HTMLButtonElement).disabled).toBe(true);

    await userEvent.click(await screen.findByTestId("public-manage-day-2026-12-08"));
    expect(dayMock.mock.calls[0].slice(0, 3)).toEqual(["bella", "abc.123", "2026-12-08"]);
    expect((screen.getByTestId("public-manage-confirm-move") as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(await screen.findByTestId("public-manage-slot-09:30"));
    await userEvent.click(screen.getByTestId("public-manage-confirm-move"));

    expect(await screen.findByTestId("public-manage-moved")).toBeTruthy();
    expect(moveMock).toHaveBeenCalledWith("bella", "abc.123", "2026-12-08T09:30:00Z");
    expect(screen.getByTestId("public-manage-moved-when").textContent).toContain("09:30");
    expect(screen.getByTestId("public-manage-moved").textContent).toContain("enlace anterior dejó de funcionar");

    // «Ver mi turno» goes to the NEW link (the old one no longer works).
    await userEvent.click(screen.getByTestId("public-manage-see-turno"));
    expect(screen.getByTestId("where").textContent).toBe("/r/bella/turno/new.456");
  });

  it("a lost time offers the closest ones and moving to one of them works", async () => {
    const alt = slot("2026-12-08", "10:00");
    moveMock.mockRejectedValueOnce(new PublicBookingError(409, "SLOT_NO_LONGER_AVAILABLE", [alt]));
    moveMock.mockResolvedValueOnce({ available: true, status: "CONFIRMED", serviceName: "Corte", date: "2026-12-08", time: "10:00", manageUrl: "x/turno/n.1" });
    renderAt();
    await userEvent.click(await screen.findByTestId("public-manage-move"));
    await userEvent.click(await screen.findByTestId("public-manage-day-2026-12-08"));
    await userEvent.click(await screen.findByTestId("public-manage-slot-09:00"));
    await userEvent.click(screen.getByTestId("public-manage-confirm-move"));

    expect((await screen.findByTestId("public-manage-slot-lost")).textContent).toContain("ya no está disponible");
    await userEvent.click(screen.getByTestId("public-manage-alternative-0"));
    await screen.findByTestId("public-manage-moved");
    expect(moveMock.mock.calls[1][2]).toBe(alt.startAt);
  });

  it("with no free time in the window it says so", async () => {
    daysMock.mockResolvedValue({ available: true, days: [{ date: "2026-12-07", freeSlots: 0 }] });
    renderAt();
    await userEvent.click(await screen.findByTestId("public-manage-move"));
    expect(await screen.findByTestId("public-manage-no-availability")).toBeTruthy();
  });

  it("«Cambiar horario» can be abandoned without changing anything", async () => {
    renderAt();
    await userEvent.click(await screen.findByTestId("public-manage-move"));
    await userEvent.click(await screen.findByTestId("public-manage-keep"));
    expect(screen.queryByTestId("public-manage-move-panel")).toBeNull();
    expect(moveMock).not.toHaveBeenCalled();
  });

  it("is translated to English", async () => {
    void i18n.changeLanguage("en");
    renderAt();
    expect((await screen.findByTestId("public-manage-status")).textContent).toBe("Confirmed");
    expect(screen.getByTestId("public-manage-cancel").textContent).toBe("Cancel appointment");
    expect(screen.getByTestId("public-manage-move").textContent).toBe("Change time");
  });
});
