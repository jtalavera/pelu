import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/patchTests";
import i18n from "../i18n";
import { PatchAlertBanner } from "./PatchAlertBanner";

let flagOn = true;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) => flagOn && key === "TECHNICAL_RECORD",
}));
vi.mock("../api/patchTests", async (orig) => ({
  ...(await orig<typeof import("../api/patchTests")>()),
  getClientAlerts: vi.fn(),
}));

const alerts = (over: Partial<api.ClientAlerts> = {}): api.ClientAlerts => ({
  allergy: false,
  patchStatus: "VALID",
  validityMonths: 6,
  lastTestOn: null,
  ...over,
});

function show(props: Partial<React.ComponentProps<typeof PatchAlertBanner>> = {}) {
  render(
    <I18nextProvider i18n={i18n}>
      <PatchAlertBanner clientId={4} requiresTest={false} {...props} />
    </I18nextProvider>,
  );
}

describe("PatchAlertBanner (HU-FTE-06 criterio 5)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    flagOn = true;
    void i18n.changeLanguage("es");
    vi.mocked(api.getClientAlerts).mockReset();
  });

  it("muestra «Alergia registrada» sin detalle", async () => {
    vi.mocked(api.getClientAlerts).mockResolvedValue(alerts({ allergy: true }));
    show();
    expect((await screen.findByTestId("patch-alert-allergy")).textContent).toContain("Alergia registrada");
  });

  it("si el servicio pide test: «Sin test de parche registrado» sin ninguno y «Sin test de parche vigente» si venció", async () => {
    vi.mocked(api.getClientAlerts).mockResolvedValue(alerts({ patchStatus: "NONE" }));
    show({ requiresTest: true });
    expect((await screen.findByTestId("patch-alert-none")).textContent).toContain("Sin test de parche registrado");
    cleanup();
    vi.mocked(api.getClientAlerts).mockResolvedValue(alerts({ patchStatus: "EXPIRED" }));
    show({ requiresTest: true });
    expect((await screen.findByTestId("patch-alert-missing")).textContent).toContain("Sin test de parche vigente");
  });

  it("muestra «Test de parche positivo»", async () => {
    vi.mocked(api.getClientAlerts).mockResolvedValue(alerts({ patchStatus: "POSITIVE" }));
    show({ requiresTest: true });
    expect((await screen.findByTestId("patch-alert-positive")).textContent).toContain("Test de parche positivo");
  });

  it("sin alertas, sin clienta o con el módulo apagado no dibuja nada", async () => {
    vi.mocked(api.getClientAlerts).mockResolvedValue(alerts());
    show({ requiresTest: true });
    await waitFor(() => expect(api.getClientAlerts).toHaveBeenCalled());
    expect(screen.queryByTestId("patch-alerts")).toBeNull();
    cleanup();
    show({ clientId: null });
    expect(screen.queryByTestId("patch-alerts")).toBeNull();
    cleanup();
    flagOn = false;
    vi.mocked(api.getClientAlerts).mockClear();
    show();
    expect(api.getClientAlerts).not.toHaveBeenCalled();
    expect(screen.queryByTestId("patch-alerts")).toBeNull();
  });

  it("un fallo al consultar no rompe la pantalla", async () => {
    vi.mocked(api.getClientAlerts).mockRejectedValue(new Error("boom"));
    show();
    await waitFor(() => expect(api.getClientAlerts).toHaveBeenCalled());
    expect(screen.queryByTestId("patch-alerts")).toBeNull();
  });
});
