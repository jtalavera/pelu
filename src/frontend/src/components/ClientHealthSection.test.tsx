import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import * as api from "../api/patchTests";
import type { PatchTest } from "../api/patchTests";
import i18n from "../i18n";
import { ClientHealthSection } from "./ClientHealthSection";

vi.mock("../api/patchTests", async (orig) => ({
  ...(await orig<typeof import("../api/patchTests")>()),
  getAllergies: vi.fn(),
  saveAllergies: vi.fn(),
  listPatchTests: vi.fn(),
  addPatchTest: vi.fn(),
  voidPatchTest: vi.fn(),
}));

const test1: PatchTest = {
  id: 1,
  performedOn: "2026-10-01",
  product: "Tinte rubio 7.1",
  result: "NEGATIVE",
  notes: null,
  createdByName: "LUCIA",
  createdAt: "2026-10-01T15:00:00Z",
  voided: false,
  voidReason: null,
};

function show(readOnly = false, onChanged = vi.fn()) {
  render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <ClientHealthSection clientId={4} readOnly={readOnly} onChanged={onChanged} />
      </ThemeProvider>
    </I18nextProvider>,
  );
  return onChanged;
}

describe("ClientHealthSection (HU-FTE-06 criterios 1 y 2)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    void i18n.changeLanguage("es");
    vi.mocked(api.getAllergies).mockResolvedValue({ allergens: ["PPD"], notes: "Amoníaco", surveyedOn: "2026-10-01", updatedAt: null, registered: true });
    vi.mocked(api.listPatchTests).mockResolvedValue([test1]);
    vi.mocked(api.saveAllergies).mockReset();
    vi.mocked(api.addPatchTest).mockReset();
    vi.mocked(api.voidPatchTest).mockReset();
  });

  it("carga la lista rápida marcada, el texto, la fecha de relevamiento y los tests con quién los cargó", async () => {
    show();
    const ppd = (await screen.findByTestId("allergy-code-PPD")) as HTMLInputElement;
    expect(ppd.checked).toBe(true);
    expect((screen.getByTestId("allergy-code-LATEX") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("Detalle (opcional)") as HTMLTextAreaElement).value).toBe("Amoníaco");
    expect(screen.getByTestId("allergy-surveyed").textContent).toMatch(/Último relevamiento/);
    expect(screen.getByTestId("patch-test-row").textContent).toMatch(/Tinte rubio 7\.1.*Negativo/);
    expect(screen.getByTestId("patch-test-row").textContent).toContain("LUCIA");
  });

  it("guarda las alergias con lo marcado y avisa a quien muestra la alerta", async () => {
    vi.mocked(api.saveAllergies).mockResolvedValue({ allergens: ["PPD", "LATEX"], notes: "Amoníaco", surveyedOn: "2026-12-03", updatedAt: null, registered: true });
    const onChanged = show();
    await userEvent.click(await screen.findByTestId("allergy-code-LATEX"));
    await userEvent.click(screen.getByTestId("allergy-save"));
    await waitFor(() => expect(api.saveAllergies).toHaveBeenCalledWith(4, { allergens: ["PPD", "LATEX"], notes: "Amoníaco" }));
    expect((await screen.findByTestId("allergy-message")).textContent).toContain("Alergias guardadas");
    expect(onChanged).toHaveBeenCalled();
  });

  it("un test sin producto muestra la regla y un ejemplo, y no llama al servidor", async () => {
    show();
    await userEvent.click(await screen.findByTestId("patch-test-add"));
    const err = await screen.findByText(/Escribí el producto probado/);
    expect(err.textContent).toContain("Ejemplo: Tinte rubio 7.1");
    expect(err.getAttribute("role")).toBe("alert");
    expect(api.addPatchTest).not.toHaveBeenCalled();
  });

  it("agrega un test, vuelve a listar y avisa", async () => {
    vi.mocked(api.addPatchTest).mockResolvedValue({ ...test1, id: 2, result: "POSITIVE" });
    vi.mocked(api.listPatchTests).mockResolvedValueOnce([test1]).mockResolvedValueOnce([{ ...test1, id: 2, result: "POSITIVE" }, test1]);
    const onChanged = show();
    await userEvent.type(await screen.findByLabelText("Producto"), "Decolorante");
    await userEvent.selectOptions(screen.getByLabelText("Resultado"), "POSITIVE");
    await userEvent.click(screen.getByTestId("patch-test-add"));
    await waitFor(() =>
      expect(api.addPatchTest).toHaveBeenCalledWith(4, expect.objectContaining({ product: "Decolorante", result: "POSITIVE", notes: null })),
    );
    await waitFor(() => expect(screen.getAllByTestId("patch-test-row")).toHaveLength(2));
    expect(onChanged).toHaveBeenCalled();
  });

  it("«cargado por error» pide un motivo y el test queda en la lista, marcado", async () => {
    vi.mocked(api.voidPatchTest).mockResolvedValue({ ...test1, voided: true, voidReason: "Clienta equivocada" });
    vi.mocked(api.listPatchTests)
      .mockResolvedValueOnce([test1])
      .mockResolvedValueOnce([{ ...test1, voided: true, voidReason: "Clienta equivocada" }]);
    show();
    await userEvent.click(await screen.findByTestId("patch-test-void"));
    await userEvent.click(screen.getByTestId("patch-test-void-confirm"));
    expect(await screen.findByText(/Escribí el motivo/)).toBeTruthy();
    expect(api.voidPatchTest).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText("Motivo"), "Clienta equivocada");
    await userEvent.click(screen.getByTestId("patch-test-void-confirm"));
    await waitFor(() => expect(api.voidPatchTest).toHaveBeenCalledWith(4, 1, "Clienta equivocada"));
    const voided = await screen.findByTestId("patch-test-voided");
    expect(voided.textContent).toContain("Cargado por error");
    expect(voided.textContent).toContain("Clienta equivocada");
    expect(screen.queryByTestId("patch-test-void")).toBeNull();
  });

  it("una clienta inactiva se ve pero no se edita", async () => {
    show(true);
    await screen.findByTestId("allergy-code-PPD");
    expect((screen.getByTestId("allergy-code-PPD") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByTestId("allergy-save")).toBeNull();
    expect(screen.queryByTestId("patch-test-form")).toBeNull();
    expect(screen.queryByTestId("patch-test-void")).toBeNull();
    expect(screen.getByTestId("patch-test-row")).toBeTruthy();
  });
});
