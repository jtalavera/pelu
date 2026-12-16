import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/patchTests";
import i18n from "../i18n";
import { PatchTestSettingsSection } from "./PatchTestSettingsSection";

let flagOn = true;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) => flagOn && key === "TECHNICAL_RECORD",
}));
vi.mock("../api/patchTests", async (orig) => ({
  ...(await orig<typeof import("../api/patchTests")>()),
  getPatchSettings: vi.fn(),
  savePatchSettings: vi.fn(),
}));

const settings = (): api.PatchSettings => ({
  validityMonths: 6,
  blockOnPositive: false,
  services: [
    { id: 1, name: "Tinte", requiresPatchTest: true },
    { id: 2, name: "Corte", requiresPatchTest: false },
  ],
});

function show() {
  render(
    <I18nextProvider i18n={i18n}>
      <PatchTestSettingsSection />
    </I18nextProvider>,
  );
}

describe("PatchTestSettingsSection (HU-FTE-06 criterios 3, 4 y 6)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    flagOn = true;
    void i18n.changeLanguage("es");
    vi.mocked(api.getPatchSettings).mockResolvedValue(settings());
    vi.mocked(api.savePatchSettings).mockReset();
  });

  it("muestra la vigencia, el bloqueo y los servicios con su casilla", async () => {
    show();
    expect(((await screen.findByLabelText("Vigencia del test (meses)")) as HTMLInputElement).value).toBe("6");
    expect((screen.getByTestId("patch-required-1") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId("patch-required-2") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByTestId("patch-block-switch") as HTMLInputElement).checked).toBe(false);
  });

  it("guarda la vigencia, el bloqueo y los servicios elegidos", async () => {
    vi.mocked(api.savePatchSettings).mockResolvedValue(settings());
    show();
    const months = await screen.findByLabelText("Vigencia del test (meses)");
    await userEvent.clear(months);
    await userEvent.type(months, "3");
    await userEvent.click(screen.getByTestId("patch-block-switch"));
    await userEvent.click(screen.getByTestId("patch-required-2"));
    await userEvent.click(screen.getByTestId("patch-settings-save"));
    await waitFor(() =>
      expect(api.savePatchSettings).toHaveBeenCalledWith({ validityMonths: 3, blockOnPositive: true, requiredServiceIds: [1, 2] }),
    );
    expect(await screen.findByTestId("patch-settings-saved")).toBeTruthy();
  });

  it("una vigencia fuera de rango muestra la regla con ejemplo y no guarda", async () => {
    show();
    const months = await screen.findByLabelText("Vigencia del test (meses)");
    await userEvent.clear(months);
    await userEvent.type(months, "99");
    await userEvent.click(screen.getByTestId("patch-settings-save"));
    const err = await screen.findByText(/Ingresá meses enteros de 1 a 60/);
    expect(err.textContent).toContain("Ejemplo: 6");
    expect(err.getAttribute("role")).toBe("alert");
    expect(api.savePatchSettings).not.toHaveBeenCalled();
  });

  it("con el módulo apagado no dibuja nada ni pide datos", () => {
    flagOn = false;
    vi.mocked(api.getPatchSettings).mockClear();
    show();
    expect(screen.queryByTestId("patch-settings")).toBeNull();
    expect(api.getPatchSettings).not.toHaveBeenCalled();
  });
});
