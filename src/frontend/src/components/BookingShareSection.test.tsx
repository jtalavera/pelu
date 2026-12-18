import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/bookingShare";
import type { BookingShare } from "../api/bookingShare";
import i18n from "../i18n";
import { BookingShareSection } from "./BookingShareSection";

vi.mock("../api/bookingShare", async (orig) => ({
  ...(await orig<typeof import("../api/bookingShare")>()),
  getBookingShare: vi.fn(),
  fetchBookingQr: vi.fn(),
}));

function share(overrides: Partial<BookingShare> = {}): BookingShare {
  return {
    salonName: "Salón Bella",
    url: "https://app.example.com/r/bella",
    instagramText: "Reservá tu turno en Salón Bella 👇\nhttps://app.example.com/r/bella?c=instagram",
    whatsappText: "Hola! Podés reservar acá: https://app.example.com/r/bella?c=whatsapp",
    links: [
      { origin: "instagram", url: "https://app.example.com/r/bella?c=instagram" },
      { origin: "facebook", url: "https://app.example.com/r/bella?c=facebook" },
      { origin: "tiktok", url: "https://app.example.com/r/bella?c=tiktok" },
      { origin: "google", url: "https://app.example.com/r/bella?c=google" },
      { origin: "local", url: "https://app.example.com/r/bella?c=local" },
      { origin: "whatsapp", url: "https://app.example.com/r/bella?c=whatsapp" },
    ],
    counts: [
      { origin: "instagram", count: 3 },
      { origin: "facebook", count: 0 },
      { origin: "local", count: 1 },
      { origin: "direct", count: 2 },
    ],
    days: 30,
    ...overrides,
  };
}

function show() {
  render(
    <I18nextProvider i18n={i18n}>
      <BookingShareSection />
    </I18nextProvider>,
  );
}

describe("BookingShareSection (RSV-10 / HU-90)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    void i18n.changeLanguage("es");
    vi.mocked(api.getBookingShare).mockReset().mockResolvedValue(share());
    vi.mocked(api.fetchBookingQr).mockReset().mockResolvedValue(new Blob(["png"], { type: "image/png" }));
    URL.createObjectURL = vi.fn(() => "blob:qr");
    URL.revokeObjectURL = vi.fn();
  });

  function copyMock() {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    return writeText;
  }

  /** The secondary actions of a place live in its «⋯» menu: open it first. */
  async function openMenu(origin: string) {
    await userEvent.click(screen.getByTestId(`booking-share-more-${origin}`));
    return screen.findByRole("menu");
  }

  it("lists one row per place in a fixed order, each with its own link", async () => {
    show();
    await screen.findByTestId("booking-share-links");
    const rows = screen.getByTestId("booking-share-links").querySelectorAll(":scope > li");
    expect([...rows].map((r) => r.getAttribute("data-testid"))).toEqual(
      ["instagram", "whatsapp", "local", "google", "facebook", "tiktok"].map((o) => `booking-share-link-row-${o}`),
    );
    for (const origin of ["instagram", "facebook", "tiktok", "google", "local", "whatsapp"]) {
      expect(screen.getByTestId(`booking-share-link-${origin}`).textContent).toBe(`https://app.example.com/r/bella?c=${origin}`);
    }
    expect(screen.getByTestId("booking-share-link-row-local").textContent).toContain("Cartel o local");
  });

  it("has column titles and a «⋯» menu only in the places that have more actions", async () => {
    show();
    await screen.findByTestId("booking-share-links");
    expect(screen.getByTestId("booking-share-columns").textContent).toBe("LugarEnlaceReservas");
    for (const origin of ["instagram", "whatsapp", "local"]) expect(screen.getByTestId(`booking-share-more-${origin}`)).toBeTruthy();
    for (const origin of ["google", "facebook", "tiktok"]) expect(screen.queryByTestId(`booking-share-more-${origin}`)).toBeNull();
    // the actions are not on the row any more: they appear when the menu opens
    expect(screen.queryByTestId("booking-share-text-toggle-instagram")).toBeNull();
    expect(screen.queryByTestId("booking-share-download")).toBeNull();
    await openMenu("local");
    expect(screen.getByTestId("booking-share-download")).toBeTruthy();
    expect(screen.getByTestId("booking-share-print")).toBeTruthy();
  });

  it("copies exactly the link of the row and flags only that button as copied", async () => {
    const writeText = copyMock();
    show();
    await screen.findByTestId("booking-share-links");
    await userEvent.click(screen.getByTestId("booking-share-link-copy-tiktok"));
    expect(writeText).toHaveBeenCalledWith("https://app.example.com/r/bella?c=tiktok");
    expect(screen.getByTestId("booking-share-link-copy-tiktok").textContent).toBe("¡Copiado!");
    expect(screen.getByTestId("booking-share-link-copy-google").textContent).toBe("Copiar enlace");
    expect(screen.getByRole("button", { name: "Copiar el enlace de TikTok" })).toBeTruthy();
  });

  it("shows the bookings of each row, «Sin reservas todavía» for the empty ones, the total and the direct ones", async () => {
    show();
    expect((await screen.findByTestId("booking-share-count-instagram")).textContent).toBe("3");
    expect(screen.getByTestId("booking-share-count-local").textContent).toBe("1");
    expect(screen.queryByTestId("booking-share-count-facebook")).toBeNull();
    expect(screen.getByTestId("booking-share-none-facebook").textContent).toBe("Sin reservas todavía");
    expect(screen.getByTestId("booking-share-none-tiktok")).toBeTruthy();
    expect(screen.getByTestId("booking-share-dash-note").textContent).toContain("«—»");
    expect(screen.getByTestId("booking-share-count-total").textContent).toContain("6");
    expect(screen.getByTestId("booking-share-count-total").textContent).toContain("últimos 30 días");
    expect(screen.getByTestId("booking-share-count-direct").textContent).toBe("2 reservas más llegaron por el enlace directo, sin origen.");
    // the old «Reservas por origen» table is gone
    expect(screen.queryByTestId("booking-share-stats-table")).toBeNull();
  });

  it("uses the singular for a single direct booking and omits the note when there is none", async () => {
    vi.mocked(api.getBookingShare).mockResolvedValue(share({ counts: [{ origin: "instagram", count: 1 }, { origin: "direct", count: 1 }] }));
    show();
    expect((await screen.findByTestId("booking-share-count-direct")).textContent).toContain("1 reserva más llegó");
    cleanup();
    vi.mocked(api.getBookingShare).mockResolvedValue(share({ counts: [{ origin: "instagram", count: 1 }] }));
    show();
    await screen.findByTestId("booking-share-links");
    expect(screen.queryByTestId("booking-share-count-direct")).toBeNull();
  });

  it("says so when there are no bookings yet", async () => {
    vi.mocked(api.getBookingShare).mockResolvedValue(share({ counts: [{ origin: "direct", count: 0 }] }));
    show();
    expect(await screen.findByTestId("booking-share-stats-empty")).toBeTruthy();
    expect(screen.getByTestId("booking-share-count-total").textContent).toContain("0");
    expect(screen.queryByTestId("booking-share-count-direct")).toBeNull();
  });

  it("opens the Instagram text under its row, copyable, and closes it", async () => {
    const writeText = copyMock();
    show();
    await screen.findByTestId("booking-share-links");
    expect(screen.queryByTestId("booking-share-text")).toBeNull();
    await openMenu("instagram");
    expect(screen.getByTestId("booking-share-text-toggle-instagram").getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(screen.getByTestId("booking-share-text-toggle-instagram"));
    expect(screen.queryByRole("menu")).toBeNull(); // choosing closes the menu
    await openMenu("instagram");
    expect(screen.getByTestId("booking-share-text-toggle-instagram").getAttribute("aria-pressed")).toBe("true");
    await userEvent.keyboard("{Escape}");
    const text = screen.getByTestId("booking-share-text") as HTMLTextAreaElement;
    expect(text.value).toContain("?c=instagram");
    expect(screen.getByTestId("booking-share-link-row-instagram").contains(text)).toBe(true);
    await userEvent.click(screen.getByTestId("booking-share-copy"));
    expect(writeText).toHaveBeenCalledWith(share().instagramText);
    expect(screen.getByTestId("booking-share-copy").textContent).toBe("¡Copiado!");
    await userEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(screen.queryByTestId("booking-share-text")).toBeNull();
  });

  it("opens the WhatsApp message under its row with a wa.me button; only one text is open at a time", async () => {
    const writeText = copyMock();
    show();
    await screen.findByTestId("booking-share-links");
    await openMenu("instagram");
    await userEvent.click(screen.getByTestId("booking-share-text-toggle-instagram"));
    await openMenu("whatsapp");
    await userEvent.click(screen.getByTestId("booking-share-text-toggle-whatsapp"));
    expect(screen.queryByTestId("booking-share-text")).toBeNull();
    const box = screen.getByTestId("booking-share-whatsapp-text") as HTMLTextAreaElement;
    expect(box.value).toBe(share().whatsappText);
    expect(screen.getByTestId("booking-share-whatsapp").getAttribute("href")).toBe(
      `https://wa.me/?text=${encodeURIComponent(share().whatsappText)}`,
    );
    await userEvent.click(screen.getByTestId("booking-share-whatsapp-copy"));
    expect(writeText).toHaveBeenCalledWith(share().whatsappText);
  });

  it("shows the QR in the sign's row, downloads it and opens the printable sign with the salon, the QR and the address", async () => {
    show();
    const qr = await screen.findByTestId("booking-share-qr");
    expect(screen.getByTestId("booking-share-link-row-local").contains(qr)).toBe(true);
    expect(api.fetchBookingQr).toHaveBeenCalledWith("local");
    await openMenu("local");
    await waitFor(() => expect((screen.getByTestId("booking-share-print") as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByTestId("booking-share-download") as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(screen.getByTestId("booking-share-print"));
    const poster = await screen.findByTestId("booking-poster");
    expect(poster.textContent).toContain("Salón Bella");
    expect(poster.textContent).toContain("https://app.example.com/r/bella");
    expect(poster.querySelector("img")).toBeTruthy();
  });

  it("shows an error under the sign's row when the QR cannot be generated", async () => {
    vi.mocked(api.fetchBookingQr).mockRejectedValue(new Error("boom"));
    show();
    expect((await screen.findAllByRole("alert"))[0].textContent).toContain("No se pudo generar el código QR");
    expect(screen.queryByTestId("booking-share-qr")).toBeNull();
  });

  it("renders nothing when the data cannot be read", async () => {
    vi.mocked(api.getBookingShare).mockRejectedValue(new Error("409"));
    show();
    await waitFor(() => expect(api.getBookingShare).toHaveBeenCalled());
    expect(screen.queryByTestId("booking-share")).toBeNull();
  });
});
