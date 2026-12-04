import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/technicalRecord";
import type { TechnicalEntry, TechnicalHistoryItem } from "../api/technicalRecord";
import i18n from "../i18n";
import { TechnicalEntryModal } from "./TechnicalEntryModal";

vi.mock("../api/services", () => ({ listServicesPaged: vi.fn() }));
vi.mock("../api/technicalRecord", async (orig) => ({
  ...(await orig<typeof import("../api/technicalRecord")>()),
  getClientTechnicalHistory: vi.fn(),
}));

const past = (over: Partial<TechnicalHistoryItem> = {}): TechnicalHistoryItem => ({
  entryId: 70,
  serviceRecordId: 5,
  visitDate: "2026-10-15T14:00:00Z",
  serviceId: 10,
  serviceName: "Tinte",
  professionalId: 5,
  professionalName: "Ana",
  template: "COLOR",
  schemaVersion: 1,
  values: {
    technique: "Balayage",
    result: "Rubio ceniza",
    blocks: [
      {
        zone: "ROOT",
        components: [
          { productId: 7, name: "Majirel 7.1", quantity: 30, unit: "g" },
          { productId: 8, name: "Viejo 6", quantity: 5, unit: "g" },
        ],
        oxidizer: { volume: "20", quantity: 45, unit: "ml" },
        poseMinutes: 35,
      },
    ],
  },
  unavailableProductIds: [],
  ...over,
});

function entry(over: Partial<TechnicalEntry> = {}): TechnicalEntry {
  return {
    id: 90,
    serviceId: 10,
    serviceName: "Tinte",
    professionalId: 5,
    professionalName: "Ana",
    template: "COLOR",
    schemaVersion: 1,
    values: {},
    basedOnEntryId: null,
    createdAt: "2026-12-02T10:00:00Z",
    updatedAt: "2026-12-02T10:00:00Z",
    editable: true,
    ...over,
  };
}

function show(props: Partial<React.ComponentProps<typeof TechnicalEntryModal>> = {}) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <I18nextProvider i18n={i18n}>
      <TechnicalEntryModal
        open
        serviceName="Tinte"
        professionalName="Ana"
        template="COLOR"
        entry={null}
        editable
        correctionRequired={false}
        recordId={1}
        clientId={7}
        onClose={() => {}}
        onSave={onSave}
        {...props}
      />
    </I18nextProvider>,
  );
  return { onSave };
}

describe("TechnicalEntryModal · fórmula de color (HU-FTE-02 y 03)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    void i18n.changeLanguage("es");
    vi.mocked(api.getClientTechnicalHistory).mockReset().mockResolvedValue([]);
  });

  it("first visit: no «Usar la fórmula de la última visita» button (criterio 5)", async () => {
    show();
    await waitFor(() => expect(api.getClientTechnicalHistory).toHaveBeenCalled());
    expect(api.getClientTechnicalHistory).toHaveBeenCalledWith(7, { template: "COLOR", excludeRecordId: 1, limit: 20 });
    expect(screen.queryByTestId("technical-use-last")).toBeNull();
    expect(screen.getByTestId("technical-formula")).toBeTruthy();
  });

  it("Libre has neither the formula nor the history", async () => {
    show({ template: "LIBRE" });
    expect(screen.queryByTestId("technical-formula")).toBeNull();
    expect(api.getClientTechnicalHistory).not.toHaveBeenCalled();
  });

  it("copies the last visit's technique and formula, editable, and saves it as based on that visit", async () => {
    vi.mocked(api.getClientTechnicalHistory).mockResolvedValue([past({ unavailableProductIds: [8] })]);
    const { onSave } = show();
    await userEvent.click(await screen.findByTestId("technical-use-last"));

    expect((screen.getByLabelText("Técnica") as HTMLInputElement).value).toBe("Balayage");
    expect(screen.getByTestId("technical-based-on").textContent).toBe("Basada en la visita del 15/10/2026");
    // The product that is gone comes back as free text, with a warning.
    expect(screen.getByTestId("technical-formula-unavailable").textContent).toContain("1 producto ya no está disponible");
    expect(screen.getAllByTestId("formula-component")).toHaveLength(2);
    expect(screen.getByTestId("formula-component-name")).toHaveProperty("value", "Viejo 6");
    // Everything stays editable.
    await userEvent.clear(screen.getAllByTestId("formula-component-quantity")[0]);
    await userEvent.type(screen.getAllByTestId("formula-component-quantity")[0], "32");

    await userEvent.click(screen.getByTestId("technical-entry-save"));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const [values, , basedOn] = onSave.mock.calls[0];
    expect(basedOn).toBe(70);
    expect(values.technique).toBe("Balayage");
    expect(values.result).toBeUndefined(); // the past result is not this visit's
    expect(values.blocks[0].components[0]).toMatchObject({ productId: 7, quantity: 32, unit: "g" });
    expect(values.blocks[0].components[1]).toEqual({ name: "Viejo 6", quantity: 5, unit: "g" }); // free text now
    expect(values.blocks[0].oxidizer).toMatchObject({ volume: "20", quantity: 45, ratio: "1 : 1,22" });
    expect(values.blocks[0].poseMinutes).toBe(35);
  });

  it("«Ver historial» lets her pick any earlier visit", async () => {
    vi.mocked(api.getClientTechnicalHistory).mockResolvedValue([
      past({ entryId: 71, visitDate: "2026-11-20T14:00:00Z", values: { technique: "Retoque" } }),
      past({ entryId: 70 }),
    ]);
    const { onSave } = show();
    await userEvent.click(await screen.findByTestId("technical-history-toggle"));
    const items = screen.getAllByTestId("technical-history-item");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("20/11/2026");
    expect(items[1].textContent).toContain("15/10/2026 · Tinte · Ana · Balayage");
    await userEvent.click(screen.getAllByTestId("technical-history-use")[1]);
    expect(screen.getByTestId("technical-based-on").textContent).toContain("15/10/2026");
    expect(screen.queryByTestId("technical-history-item")).toBeNull(); // the list closes
    await userEvent.click(screen.getByTestId("technical-entry-save"));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][2]).toBe(70);
  });

  it("a saved record keeps its base even if the history no longer lists it", async () => {
    const { onSave } = show({ entry: entry({ basedOnEntryId: 55 }) });
    expect(screen.getByTestId("technical-based-on").textContent).toBe("Basada en una visita anterior");
    await userEvent.click(screen.getByTestId("technical-entry-save"));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][2]).toBe(55);
  });

  it("validates the formula before calling the server, with the rule and an example", async () => {
    const { onSave } = show();
    await userEvent.click(screen.getByTestId("formula-add-block"));
    await userEvent.click(screen.getByTestId("formula-component-other"));
    await userEvent.type(screen.getByTestId("formula-component-name"), "Tinte");
    await userEvent.type(screen.getByTestId("formula-component-quantity"), "5000");
    await userEvent.click(screen.getByTestId("technical-entry-save"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("mayor que 0 y hasta 1000");
    expect(alert.textContent).toContain("Ejemplo: 30 o 12,5");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("puts the server's path error under its field", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error(JSON.stringify({ error: "TECHNICAL_ENTRY_INVALID", field: "blocks[0].components[0].productId" })));
    show({ onSave });
    await userEvent.click(screen.getByTestId("formula-add-block"));
    await userEvent.click(screen.getByTestId("formula-component-other"));
    await userEvent.type(screen.getByTestId("formula-component-name"), "Tinte");
    await userEvent.type(screen.getByTestId("formula-component-quantity"), "5");
    await userEvent.click(screen.getByTestId("technical-entry-save"));
    expect((await screen.findByRole("alert")).textContent).toContain("no es válido");
  });

  it("read-only: shows the saved formula and no editor", () => {
    show({
      editable: false,
      entry: entry({ values: { technique: "Balayage", blocks: past().values.blocks as never } }),
    });
    expect(screen.getByTestId("technical-formula-summary").textContent).toContain("Majirel 7.1");
    expect(screen.queryByTestId("technical-formula")).toBeNull();
    expect(screen.queryByTestId("technical-entry-save")).toBeNull();
  });
});

describe("TechnicalEntryModal · plantillas Barbería, Uñas, Tratamiento y Spa (HU-FTE-01, B5)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    void i18n.changeLanguage("es");
    vi.mocked(api.getClientTechnicalHistory).mockReset().mockResolvedValue([]);
  });

  it("each template draws its own fields and none of them asks for the color formula or the history", () => {
    const expected: Record<string, string[]> = {
      BARBERIA: ["comb", "fade", "topLength", "beard", "products", "notes", "generalNotes"],
      UNAS: ["system", "shape", "length", "colorBrand", "design", "touchUpWeeks", "notes", "generalNotes"],
      TRATAMIENTO: ["product", "poseMinutes", "temperature", "notes", "generalNotes"],
      SPA: ["zone", "method", "pressure", "products", "contraindications", "notes", "generalNotes"],
    };
    for (const [template, keys] of Object.entries(expected)) {
      expect(api.technicalFields(template as never).map((f) => f.key)).toEqual(keys);
      show({ template: template as never });
      for (const k of keys) expect(document.getElementById(`technical-field-${k}`)).toBeTruthy();
      expect(screen.queryByTestId("technical-formula")).toBeNull();
      cleanup();
    }
    expect(api.getClientTechnicalHistory).not.toHaveBeenCalled();
  });

  it("saves a closed-list value and a whole number as such", async () => {
    const { onSave } = show({ template: "UNAS" });
    await userEvent.selectOptions(document.getElementById("technical-field-system") as HTMLSelectElement, "GEL");
    await userEvent.type(document.getElementById("technical-field-touchUpWeeks") as HTMLInputElement, "3");
    await userEvent.type(document.getElementById("technical-field-colorBrand") as HTMLInputElement, "OPI");
    await userEvent.click(screen.getByTestId("technical-entry-save"));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).toEqual({ system: "GEL", touchUpWeeks: 3, colorBrand: "OPI" });
  });

  it("a whole number out of range names the rule and an example, and does not call the server", async () => {
    const { onSave } = show({ template: "UNAS" });
    await userEvent.type(document.getElementById("technical-field-touchUpWeeks") as HTMLInputElement, "13");
    await userEvent.click(screen.getByTestId("technical-entry-save"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("de 1 a 12");
    expect(alert.textContent).toContain("Ejemplo: 3");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("a text over its limit names the limit and an example", async () => {
    const { onSave } = show({ template: "BARBERIA" });
    await userEvent.type(document.getElementById("technical-field-comb") as HTMLInputElement, "x".repeat(21));
    await userEvent.click(screen.getByTestId("technical-entry-save"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("hasta 20 caracteres");
    expect(alert.textContent).toContain("Ejemplo: 2");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("read-only shows the label of the chosen option, not its code", () => {
    show({ template: "SPA", editable: false, entry: entry({ template: "SPA", values: { pressure: "FIRM", zone: "Espalda" } }) });
    const values = screen.getByTestId("technical-entry-values").textContent ?? "";
    expect(values).toContain("Firme");
    expect(values).not.toContain("FIRM");
    expect(values).toContain("Espalda");
  });
});
