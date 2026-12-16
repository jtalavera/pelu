import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import PublicBookingPage from "./PublicBookingPage";

const fetchPublicBookingMock = vi.fn();
vi.mock("../api/publicBooking", () => ({
  fetchPublicBooking: (...args: unknown[]) => fetchPublicBookingMock(...args),
  publicImageUrl: (slug: string, path: string) => `/img/${slug}/${path}`,
}));

function renderAt(path: string) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/r/:slug" element={<PublicBookingPage />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("PublicBookingPage", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
    fetchPublicBookingMock.mockReset();
  });
  afterEach(() => cleanup());

  it("shows the salon's name when it is open for bookings", async () => {
    fetchPublicBookingMock.mockResolvedValue({ available: true, businessName: "Salón Bella", categories: [] });
    renderAt("/r/bella");
    expect((await screen.findByTestId("public-booking-name")).textContent).toBe("Salón Bella");
    expect(fetchPublicBookingMock).toHaveBeenCalledWith("bella", expect.anything());
  });

  it("shows the welcome message, and the address and phone only when the API sends them", async () => {
    fetchPublicBookingMock.mockResolvedValue({
      available: true,
      businessName: "Salón Bella",
      welcomeMessage: "Bienvenida",
      address: "Av. Mcal. López 1234",
      phone: "0981 123 456",
      categories: [],
    });
    renderAt("/r/bella");
    expect((await screen.findByTestId("public-booking-welcome")).textContent).toBe("Bienvenida");
    expect(screen.getByTestId("public-booking-address").textContent).toContain("Av. Mcal. López 1234");
    expect(screen.getByTestId("public-booking-phone").textContent).toContain("0981 123 456");
  });

  it("offers the language and light/dark toggles", async () => {
    fetchPublicBookingMock.mockResolvedValue({ available: false });
    renderAt("/r/nope");
    await screen.findByTestId("public-booking-unavailable");
    expect(screen.getByRole("group", { name: "Idioma" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /modo oscuro|oscuro/i })).toBeTruthy();
  });

  it("shows the neutral page when the link is not available", async () => {
    fetchPublicBookingMock.mockResolvedValue({ available: false });
    renderAt("/r/nope");
    expect((await screen.findByTestId("public-booking-unavailable")).textContent).toContain(
      "Este enlace no está disponible",
    );
  });

  it("offers a retry when the page cannot be loaded", async () => {
    fetchPublicBookingMock.mockRejectedValueOnce(new Error("PUBLIC_BOOKING_500"));
    fetchPublicBookingMock.mockResolvedValueOnce({ available: true, businessName: "Salón Bella", categories: [] });
    renderAt("/r/bella");
    expect((await screen.findByRole("alert")).textContent).toContain("No pudimos cargar la página");
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(screen.getByTestId("public-booking-name")).toBeTruthy());
  });

  it("is translated to English", async () => {
    void i18n.changeLanguage("en");
    fetchPublicBookingMock.mockResolvedValue({ available: false });
    renderAt("/r/nope");
    expect(await screen.findByText("This link is not available")).toBeTruthy();
  });

  // HU-RSV-03 criterio 2 (A3c)
  it("shows the salon's logo and wears its skin while the page is open", async () => {
    fetchPublicBookingMock.mockResolvedValue({ available: true, businessName: "Salón Bella", hasLogo: true, skin: "rosa", categories: [] });
    renderAt("/r/bella");
    const logo = (await screen.findByTestId("public-booking-logo")) as HTMLImageElement;
    expect(logo.getAttribute("src")).toBe("/img/bella/logo");
    expect(logo.getAttribute("alt")).toBe("Logo de Salón Bella");
    expect(document.documentElement.dataset.skin).toBe("rosa");
    cleanup();
    expect(document.documentElement.dataset.skin).toBeUndefined();
  });

  it("has no logo and no skin when the salon has none, and the unavailable page is never skinned", async () => {
    fetchPublicBookingMock.mockResolvedValue({ available: true, businessName: "Salón Bella", categories: [] });
    renderAt("/r/bella");
    await screen.findByTestId("public-booking-name");
    expect(screen.queryByTestId("public-booking-logo")).toBeNull();
    expect(document.documentElement.dataset.skin).toBeUndefined();
    cleanup();
    fetchPublicBookingMock.mockResolvedValue({ available: false });
    renderAt("/r/nada");
    await screen.findByTestId("public-booking-unavailable");
    expect(document.documentElement.dataset.skin).toBeUndefined();
  });
});
