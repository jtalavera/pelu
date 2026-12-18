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

describe("BookingShareSection (RSV-10)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    void i18n.changeLanguage("es");
    vi.mocked(api.getBookingShare).mockReset().mockResolvedValue(share());
    vi.mocked(api.fetchBookingQr).mockReset().mockResolvedValue(new Blob(["png"], { type: "image/png" }));
    URL.createObjectURL = vi.fn(() => "blob:qr");
    URL.revokeObjectURL = vi.fn();
  });

  it("shows the Instagram text, a WhatsApp button that opens wa.me with the text, and the QR", async () => {
    show();
    const text = (await screen.findByTestId("booking-share-text")) as HTMLTextAreaElement;
    expect(text.value).toContain("?c=instagram");
    const wa = screen.getByTestId("booking-share-whatsapp");
    expect(wa.getAttribute("href")).toBe(`https://wa.me/?text=${encodeURIComponent(share().whatsappText)}`);
    expect(await screen.findByTestId("booking-share-qr")).toBeTruthy();
    expect(api.fetchBookingQr).toHaveBeenCalledWith("local");
  });

  it("shows the WhatsApp message in its own box, copyable, next to the button that opens WhatsApp", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    show();
    const box = (await screen.findByTestId("booking-share-whatsapp-text")) as HTMLTextAreaElement;
    expect(box.value).toBe(share().whatsappText);
    await userEvent.click(screen.getByTestId("booking-share-whatsapp-copy"));
    expect(writeText).toHaveBeenCalledWith(share().whatsappText);
    expect((await screen.findByTestId("booking-share-whatsapp-copy")).textContent).toBe("¡Copiado!");
  });

  it("lists one link per origin, each with its own ?c= and a button that copies exactly that link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    show();
    await screen.findByTestId("booking-share-links");
    for (const origin of ["instagram", "facebook", "tiktok", "google", "local", "whatsapp"]) {
      expect(screen.getByTestId(`booking-share-link-${origin}`).textContent).toBe(`https://app.example.com/r/bella?c=${origin}`);
    }
    expect(screen.getByTestId("booking-share-link-row-local").textContent).toContain("Cartel o local");
    await userEvent.click(screen.getByTestId("booking-share-link-copy-tiktok"));
    expect(writeText).toHaveBeenCalledWith("https://app.example.com/r/bella?c=tiktok");
    expect(screen.getByTestId("booking-share-link-copy-tiktok").textContent).toBe("¡Copiado!");
    expect(screen.getByTestId("booking-share-link-copy-google").textContent).toBe("Copiar enlace"); // only the one copied
    expect(screen.getByRole("button", { name: "Copiar el enlace de TikTok" })).toBeTruthy();
  });

  it("lists the bookings by origin of the last 30 days, without the empty ones, and the total", async () => {
    show();
    expect((await screen.findByTestId("booking-share-count-instagram")).textContent).toContain("3");
    expect(screen.getByTestId("booking-share-count-local").textContent).toContain("1");
    expect(screen.getByTestId("booking-share-count-direct").textContent).toContain("2");
    expect(screen.queryByTestId("booking-share-count-facebook")).toBeNull();
    expect(screen.getByTestId("booking-share-count-total").textContent).toContain("6");
    expect(screen.getByText(/últimos 30 días/)).toBeTruthy();
  });

  it("says so when there are no bookings yet", async () => {
    vi.mocked(api.getBookingShare).mockResolvedValue(share({ counts: [{ origin: "direct", count: 0 }] }));
    show();
    expect(await screen.findByTestId("booking-share-stats-empty")).toBeTruthy();
  });

  it("opens the printable sign with the salon, the QR and the address", async () => {
    show();
    await screen.findByTestId("booking-share-qr");
    await waitFor(() => expect((screen.getByTestId("booking-share-print") as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(screen.getByTestId("booking-share-print"));
    const poster = await screen.findByTestId("booking-poster");
    expect(poster.textContent).toContain("Salón Bella");
    expect(poster.textContent).toContain("https://app.example.com/r/bella");
    expect(poster.querySelector("img")).toBeTruthy();
  });

  it("renders nothing when the data cannot be read", async () => {
    vi.mocked(api.getBookingShare).mockRejectedValue(new Error("409"));
    show();
    await waitFor(() => expect(api.getBookingShare).toHaveBeenCalled());
    expect(screen.queryByTestId("booking-share")).toBeNull();
  });
});
