import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import type { PublicBookingInfo, PublicSlot } from "../api/publicBooking";
import { PublicBookingPicker } from "./PublicBookingPicker";

const daysMock = vi.fn();
const dayMock = vi.fn();
vi.mock("../api/publicBooking", () => ({
  fetchPublicDays: (...a: unknown[]) => daysMock(...a),
  fetchPublicDay: (...a: unknown[]) => dayMock(...a),
  publicImageUrl: (slug: string, path: string) => `/img/${slug}/${path}`,
}));

const slot = (date: string, time: string, professionalId = 11, professionalName = "Ana"): PublicSlot => ({
  date,
  time,
  startAt: `${date}T${time}:00Z`,
  professionalId,
  professionalName,
});

const info = (over: Partial<PublicBookingInfo> = {}): PublicBookingInfo => ({
  available: true,
  businessName: "Salón Bella",
  anyProfessionalAllowed: false,
  horizonDays: 30,
  today: "2026-12-07",
  categories: [
    {
      name: "Cabello",
      services: [
        {
          id: 1,
          name: "Corte",
          professionals: [
            { id: 11, name: "Ana" },
            { id: 12, name: "Betito" },
          ],
        },
        { id: 2, name: "Tintura", professionals: [{ id: 11, name: "Ana" }] },
      ],
    },
    { name: "Uñas", services: [{ id: 3, name: "Manicura", professionals: [{ id: 12, name: "Betito" }] }] },
  ],
  ...over,
});

function renderPicker(i: PublicBookingInfo) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <PublicBookingPicker slug="bella" info={i} />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("PublicBookingPicker", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
    daysMock.mockReset();
    dayMock.mockReset();
    daysMock.mockResolvedValue({
      available: true,
      days: [
        { date: "2026-12-07", freeSlots: 0 },
        { date: "2026-12-08", freeSlots: 3 },
      ],
      earliest: slot("2026-12-08", "09:00"),
    });
    dayMock.mockResolvedValue({
      available: true,
      date: "2026-12-08",
      slots: [slot("2026-12-08", "09:00"), slot("2026-12-08", "09:30")],
    });
  });
  afterEach(() => cleanup());

  it("groups the services by category and shows only their names", () => {
    renderPicker(info());
    const groups = screen.getAllByTestId("public-booking-category");
    expect(groups).toHaveLength(2);
    expect(groups[0].textContent).toContain("Cabello");
    expect(groups[0].textContent).toContain("Corte");
    expect(groups[0].textContent).not.toMatch(/Gs|\d+ ?min/);
    expect(groups[1].textContent).toContain("Manicura");
  });

  it("offers the professionals of the chosen service, and «Cualquiera» only when the salon allows it", async () => {
    const { rerender } = renderPicker(info());
    await userEvent.click(screen.getByTestId("public-booking-service-1"));
    expect(screen.getByTestId("public-booking-professional-11")).toBeTruthy();
    expect(screen.getByTestId("public-booking-professional-12")).toBeTruthy();
    expect(screen.queryByTestId("public-booking-professional-any")).toBeNull();

    rerender(
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <PublicBookingPicker slug="bella" info={info({ anyProfessionalAllowed: true })} />
        </ThemeProvider>
      </I18nextProvider>,
    );
    expect(screen.getByTestId("public-booking-professional-any").textContent).toContain("Cualquiera");
  });

  it("a service with one professional and no «Cualquiera» needs no choice: the days load at once", async () => {
    renderPicker(info());
    await userEvent.click(screen.getByTestId("public-booking-service-2"));
    await waitFor(() => expect(daysMock).toHaveBeenCalled());
    expect(daysMock.mock.calls[0][1]).toMatchObject({ serviceId: 2, professionalId: 11, from: "2026-12-07" });
    expect(await screen.findByTestId("public-booking-day-2026-12-08")).toBeTruthy();
  });

  it("«Cualquiera» asks the API without a professional and the summary names who was assigned", async () => {
    dayMock.mockResolvedValue({
      available: true,
      date: "2026-12-08",
      slots: [slot("2026-12-08", "09:00", 12, "Betito")],
    });
    renderPicker(info({ anyProfessionalAllowed: true }));
    await userEvent.click(screen.getByTestId("public-booking-service-1"));
    await userEvent.click(screen.getByTestId("public-booking-professional-any"));
    await waitFor(() => expect(daysMock.mock.calls[0][1].professionalId).toBeNull());
    await userEvent.click(await screen.findByTestId("public-booking-day-2026-12-08"));
    await userEvent.click(await screen.findByTestId("public-booking-slot-09:00"));
    expect(screen.getByTestId("public-booking-summary-professional").textContent).toBe("Te atiende Betito");
  });

  it("shows the days with their free times, disables the empty ones and lists the times of the chosen day", async () => {
    renderPicker(info());
    await userEvent.click(screen.getByTestId("public-booking-service-1"));
    await userEvent.click(screen.getByTestId("public-booking-professional-11"));

    const empty = (await screen.findByTestId("public-booking-day-2026-12-07")) as HTMLButtonElement;
    expect(empty.disabled).toBe(true);
    const full = await screen.findByTestId("public-booking-day-2026-12-08");
    expect(full.textContent).toContain("3 horarios");

    await userEvent.click(full);
    await userEvent.click(await screen.findByTestId("public-booking-slot-09:30"));
    expect(screen.getByTestId("public-booking-summary-when").textContent).toContain("09:30");
    expect(dayMock.mock.calls[0][1]).toMatchObject({ serviceId: 1, professionalId: 11, date: "2026-12-08" });
  });

  it("«Lo antes posible» preselects the first free time", async () => {
    renderPicker(info());
    await userEvent.click(screen.getByTestId("public-booking-service-1"));
    await userEvent.click(screen.getByTestId("public-booking-professional-11"));
    await userEvent.click(await screen.findByTestId("public-booking-earliest"));
    expect(await screen.findByTestId("public-booking-summary")).toBeTruthy();
    expect(screen.getByTestId("public-booking-summary-when").textContent).toContain("09:00");
    expect(screen.getByTestId("public-booking-slot-09:00").getAttribute("aria-pressed")).toBe("true");
  });

  it("a day with no free times shows the salon's phone and the next day that has some", async () => {
    dayMock.mockResolvedValueOnce({
      available: true,
      date: "2026-12-08",
      slots: [],
      nextWithSlots: slot("2026-12-10", "10:00"),
    });
    renderPicker(info({ phone: "0981 123 456" }));
    await userEvent.click(screen.getByTestId("public-booking-service-1"));
    await userEvent.click(screen.getByTestId("public-booking-professional-11"));
    await userEvent.click(await screen.findByTestId("public-booking-day-2026-12-08"));

    expect((await screen.findByTestId("public-booking-no-slots")).textContent).toContain("No quedan horarios");
    expect(screen.getByTestId("public-booking-phone-hint").textContent).toContain("0981 123 456");
    dayMock.mockResolvedValueOnce({ available: true, date: "2026-12-10", slots: [slot("2026-12-10", "10:00")] });
    await userEvent.click(screen.getByTestId("public-booking-next-day"));
    expect(await screen.findByTestId("public-booking-slot-10:00")).toBeTruthy();
  });

  it("loads more days when the horizon goes beyond the first window", async () => {
    daysMock.mockResolvedValueOnce({
      available: true,
      days: Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(7 + i).padStart(2, "0")}`, freeSlots: 1 })),
    });
    renderPicker(info());
    await userEvent.click(screen.getByTestId("public-booking-service-1"));
    await userEvent.click(screen.getByTestId("public-booking-professional-11"));
    daysMock.mockResolvedValueOnce({ available: true, days: [{ date: "2026-12-21", freeSlots: 2 }] });
    await userEvent.click(await screen.findByTestId("public-booking-more-days"));
    expect(await screen.findByTestId("public-booking-day-2026-12-21")).toBeTruthy();
    expect(daysMock.mock.calls[1][1]).toMatchObject({ from: "2026-12-21" });
  });

  it("«Continuar» opens the data form for the chosen time, and «Cambiar horario» comes back to the choices", async () => {
    renderPicker(info());
    await userEvent.click(screen.getByTestId("public-booking-service-1"));
    await userEvent.click(screen.getByTestId("public-booking-professional-11"));
    await userEvent.click(await screen.findByTestId("public-booking-earliest"));
    await userEvent.click(await screen.findByTestId("public-booking-continue"));

    expect(screen.getByTestId("public-booking-details-step")).toBeTruthy();
    expect(screen.getByTestId("public-booking-checkout-choice").textContent).toContain("09:00");
    expect(screen.queryByTestId("public-booking-service-1")).toBeNull();

    await userEvent.click(screen.getByTestId("public-booking-back"));
    expect(screen.getByTestId("public-booking-service-1")).toBeTruthy();
    expect(screen.getByTestId("public-booking-summary")).toBeTruthy(); // the choice is still there
  });

  it("says so when the salon has nothing to book online", () => {
    renderPicker(info({ categories: [] }));
    expect(screen.getByTestId("public-booking-no-services").textContent).toContain("todavía no tiene servicios");
  });

  it("is translated to English", async () => {
    void i18n.changeLanguage("en");
    renderPicker(info({ anyProfessionalAllowed: true }));
    await userEvent.click(screen.getByTestId("public-booking-service-1"));
    expect(screen.getByTestId("public-booking-professional-any").textContent).toContain("Anyone");
    expect(screen.getByText("2. Choose who")).toBeTruthy();
  });

  // HU-RSV-03 criterio 3 y 4 (A3c)
  it("shows each service's duration and price, in guaraníes", () => {
    renderPicker(
      info({
        categories: [
          { name: "Cabello", services: [{ id: 1, name: "Corte", durationMinutes: 45, price: 150000, professionals: [{ id: 11, name: "Ana" }] }] },
        ],
      }),
    );
    const meta = screen.getByTestId("public-booking-service-meta-1").textContent ?? "";
    expect(meta).toContain("45 min");
    expect(meta).toContain("150.000");
  });

  it("shows a professional's photo from the public API, or her initials when she has none", async () => {
    renderPicker(
      info({
        categories: [
          {
            name: "Cabello",
            services: [{ id: 1, name: "Corte", professionals: [{ id: 11, name: "Ana", hasPhoto: true }, { id: 12, name: "Betito" }] }],
          },
        ],
      }),
    );
    await userEvent.click(screen.getByTestId("public-booking-service-1"));
    const photo = screen.getByTestId("public-booking-professional-photo-11") as HTMLImageElement;
    expect(photo.getAttribute("src")).toBe("/img/bella/professionals/11/photo");
    expect(photo.getAttribute("alt")).toBe("Foto de Ana");
    expect(screen.queryByTestId("public-booking-professional-photo-12")).toBeNull();
    expect(screen.getByTestId("public-booking-professional-12").textContent).toContain("B"); // initials
  });

  it("falls back to her initials when the photo cannot be loaded", async () => {
    renderPicker(info({ categories: [{ name: "C", services: [{ id: 1, name: "Corte", professionals: [{ id: 11, name: "Ana", hasPhoto: true }] }] }] }));
    await userEvent.click(screen.getByTestId("public-booking-service-1"));
    const photo = screen.getByTestId("public-booking-professional-photo-11");
    photo.dispatchEvent(new Event("error"));
    await waitFor(() => expect(screen.queryByTestId("public-booking-professional-photo-11")).toBeNull());
    expect(screen.getByTestId("public-booking-professional-11").textContent).toContain("A");
  });
});
