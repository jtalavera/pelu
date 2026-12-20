import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { I18nextProvider } from "react-i18next";
import i18n from "../../i18n";
import SettingsLayout, { SettingsIndex } from "./SettingsLayout";

let meRole: "ADMIN" | "PROFESSIONAL" = "ADMIN";
vi.mock("../../hooks/useMe", () => ({
  useMe: () => ({
    me: {
      userId: 1,
      tenantId: 1,
      email: "isabelzymanscki@gmail.com",
      role: meRole,
      professionalId: null,
    },
    loading: false,
  }),
}));

let sifenFlagEnabled = true;
let bookingFlagEnabled = true;
vi.mock("../../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) => {
    if (key === "SIFEN_ELECTRONIC_INVOICING") return sifenFlagEnabled;
    if (key === "ONLINE_BOOKING") return bookingFlagEnabled;
    return false;
  },
}));

let wideScreen = true;
vi.mock("../../hooks/useMediaQuery", () => ({
  useMediaQuery: () => wideScreen,
}));

function renderLayout(path = "/app/settings/business") {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/settings" element={<SettingsLayout />}>
            <Route index element={<SettingsIndex />} />
            <Route path="business" element={<div>Negocio content</div>} />
            <Route path="fiscal-stamp" element={<div>Timbrado content</div>} />
            <Route path="taxes" element={<div>Impuestos content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  );
}

function nav() {
  return screen.getByRole("navigation", { name: "Configuración" });
}

describe("SettingsLayout", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
    meRole = "ADMIN";
    sifenFlagEnabled = true;
    bookingFlagEnabled = true;
    wideScreen = true;
  });

  afterEach(() => {
    cleanup();
  });

  it("lists every section for an admin, grouped, with no «Más» menu", () => {
    renderLayout();
    const n = within(nav());
    for (const name of [
      "Negocio",
      "Reservas online",
      "Ausencias y cierres",
      "Dispositivos compartidos",
      "Avisos enviados",
      "Timbrado",
      "Impuestos",
      "SIFEN",
      "Auditoría",
    ]) {
      expect(n.getByRole("link", { name })).toBeTruthy();
    }
    expect(screen.queryByRole("button", { name: "Más" })).toBeNull();
    expect(n.getByText("Mi salón")).toBeTruthy();
    expect(n.getByText("Facturación")).toBeTruthy();
    expect(n.getByText("Seguridad")).toBeTruthy();
  });

  it("marks the open section as the current page and titles the content with it", () => {
    renderLayout("/app/settings/taxes");
    expect(within(nav()).getByRole("link", { name: "Impuestos" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav()).getByRole("link", { name: "Negocio" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByTestId("settings-section-title").textContent).toBe("Impuestos");
    expect(screen.getByText("Impuestos content")).toBeTruthy();
  });

  it("hides SIFEN when its feature flag is off for the tenant; the other sections stay", () => {
    sifenFlagEnabled = false;
    renderLayout();
    const n = within(nav());
    expect(n.queryByRole("link", { name: "SIFEN" })).toBeNull();
    expect(n.getByRole("link", { name: "Negocio" })).toBeTruthy();
    expect(n.getByRole("link", { name: "Timbrado" })).toBeTruthy();
  });

  it("hides Reservas online when ONLINE_BOOKING is off", () => {
    bookingFlagEnabled = false;
    renderLayout();
    expect(within(nav()).queryByRole("link", { name: "Reservas online" })).toBeNull();
  });

  it("a non-admin only gets Timbrado and Impuestos, under Facturación", () => {
    meRole = "PROFESSIONAL";
    renderLayout("/app/settings/taxes");
    const n = within(nav());
    expect(n.getByRole("link", { name: "Timbrado" })).toBeTruthy();
    expect(n.getByRole("link", { name: "Impuestos" })).toBeTruthy();
    for (const name of ["Negocio", "SIFEN", "Auditoría", "Ausencias y cierres", "Dispositivos compartidos", "Avisos enviados"]) {
      expect(n.queryByRole("link", { name })).toBeNull();
    }
    expect(n.queryByText("Mi salón")).toBeNull();
    expect(n.queryByText("Seguridad")).toBeNull();
  });

  it("on a wide screen /app/settings opens the first section", () => {
    renderLayout("/app/settings");
    expect(screen.getByText("Negocio content")).toBeTruthy();
    expect(screen.getByTestId("settings-section-title").textContent).toBe("Negocio");
  });

  it("on a phone /app/settings shows the list and no back link; a section shows «‹ Configuración»", () => {
    wideScreen = false;
    const first = renderLayout("/app/settings");
    expect(screen.queryByTestId("settings-back")).toBeNull();
    expect(within(nav()).getByRole("link", { name: "Negocio" })).toBeTruthy();
    expect(screen.queryByText("Negocio content")).toBeNull();
    first.unmount();

    renderLayout("/app/settings/business");
    const back = screen.getByTestId("settings-back");
    expect(back.getAttribute("href")).toBe("/app/settings");
  });
});
