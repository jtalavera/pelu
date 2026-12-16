import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import i18n from "../i18n";
import { TenantBookingAddressSection } from "./TenantBookingAddressSection";

const api = { get: vi.fn(), set: vi.fn() };
vi.mock("../api/platformTenants", () => ({
  getTenantBookingAddress: (...a: unknown[]) => api.get(...a),
  setTenantBookingAddress: (...a: unknown[]) => api.set(...a),
}));

const withAddress = { slug: "salon-bella", publicUrl: "https://app.test/r/salon-bella" };
const noAddress = { slug: null, publicUrl: null };

function renderSection() {
  return render(
    <I18nextProvider i18n={i18n}>
      <TenantBookingAddressSection tenantId={7} />
    </I18nextProvider>,
  );
}

/** The server answers the way ResponseStatusException does through the app's error parser. */
const serverError = (code: string) => new Error(JSON.stringify({ error: code }));

describe("TenantBookingAddressSection (Platform Admin)", () => {
  beforeEach(() => {
    void i18n.changeLanguage("en");
    api.get.mockReset().mockResolvedValue(noAddress);
    api.set.mockReset();
  });
  afterEach(() => cleanup());

  it("loads the tenant's current address into the field", async () => {
    api.get.mockResolvedValue(withAddress);
    renderSection();
    const field = (await screen.findByLabelText("Booking page address")) as HTMLInputElement;
    expect(field.value).toBe("salon-bella");
    expect(api.get).toHaveBeenCalledWith(7);
    expect(screen.getByTestId("tenant-booking-url").textContent).toContain("https://app.test/r/salon-bella");
  });

  it("saves a valid address for that tenant, trimmed, and confirms it", async () => {
    api.set.mockResolvedValue(withAddress);
    renderSection();
    await userEvent.type(await screen.findByLabelText("Booking page address"), "  Salon-Bella ");
    await userEvent.click(screen.getByTestId("tenant-booking-save"));
    expect(api.set).toHaveBeenCalledWith(7, "Salon-Bella");
    expect(await screen.findByTestId("tenant-booking-saved")).toBeTruthy();
  });

  it("Enter in the field saves, like clicking the button", async () => {
    api.set.mockResolvedValue(withAddress);
    renderSection();
    await userEvent.type(await screen.findByLabelText("Booking page address"), "salon-bella{Enter}");
    expect(api.set).toHaveBeenCalledWith(7, "salon-bella");
  });

  it("a too short address says it is a length problem, without calling the server", async () => {
    renderSection();
    await userEvent.type(await screen.findByLabelText("Booking page address"), "ab");
    await userEvent.click(screen.getByTestId("tenant-booking-save"));
    const error = await screen.findByText(/between 3 and 40 characters.*Example: salon-bella/);
    expect(error.getAttribute("role")).toBe("alert");
    expect(api.set).not.toHaveBeenCalled();
  });

  it("an address of enough letters but with a space or accent is a FORMAT problem, not a length one", async () => {
    renderSection();
    const field = await screen.findByLabelText("Booking page address");
    for (const bad of ["Con Espacios", "salón-bella", "salon_bella"]) {
      await userEvent.clear(field);
      await userEvent.type(field, bad);
      await userEvent.click(screen.getByTestId("tenant-booking-save"));
      const error = await screen.findByText(/Use only lower-case letters without accents.*Example: salon-bella/);
      expect(error.getAttribute("role")).toBe("alert");
      expect(screen.queryByText(/between 3 and 40 characters/)).toBeNull();
    }
    expect(api.set).not.toHaveBeenCalled();
  });

  it("shows the server's own reason: reserved word and address already taken", async () => {
    renderSection();
    const field = await screen.findByLabelText("Booking page address");

    api.set.mockRejectedValueOnce(serverError("BOOKING_SLUG_RESERVED"));
    await userEvent.type(field, "admin");
    await userEvent.click(screen.getByTestId("tenant-booking-save"));
    expect(await screen.findByText(/reserved by the application/)).toBeTruthy();
    expect(screen.queryByText(/between 3 and 40 characters/)).toBeNull();

    api.set.mockRejectedValueOnce(serverError("BOOKING_SLUG_TAKEN"));
    await userEvent.clear(field);
    await userEvent.type(field, "ocupada");
    await userEvent.click(screen.getByTestId("tenant-booking-save"));
    expect(await screen.findByText(/already used by another salon/)).toBeTruthy();
  });

  it("warns that changing an existing address breaks the old link", async () => {
    api.get.mockResolvedValue(withAddress);
    renderSection();
    const field = await screen.findByLabelText("Booking page address");
    expect(screen.queryByTestId("tenant-booking-change-warning")).toBeNull();
    await userEvent.clear(field);
    await userEvent.type(field, "otro-nombre");
    expect(screen.getByTestId("tenant-booking-change-warning")).toBeTruthy();
  });

  it("is translated to Spanish", async () => {
    void i18n.changeLanguage("es");
    renderSection();
    expect(await screen.findByLabelText("Dirección de la página de reservas")).toBeTruthy();
    expect(screen.getByText("Guardar dirección")).toBeTruthy();
  });
});
