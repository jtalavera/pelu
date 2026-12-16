import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/technicalRecord";
import type { TechnicalEntry, TechnicalRecordView, TechnicalSlot } from "../api/technicalRecord";
import i18n from "../i18n";
import { TechnicalRecordSection } from "./TechnicalRecordSection";

let flagOn = true;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) => flagOn && key === "TECHNICAL_RECORD",
}));
vi.mock("../api/technicalRecord", async (orig) => ({
  ...(await orig<typeof import("../api/technicalRecord")>()),
  getTechnicalEntries: vi.fn(),
  saveTechnicalEntry: vi.fn(),
  deleteTechnicalEntry: vi.fn(),
}));

function slot(overrides: Partial<TechnicalSlot> = {}): TechnicalSlot {
  return {
    serviceId: 10,
    serviceName: "Tinte",
    professionalId: 5,
    professionalName: "Ana",
    template: "COLOR",
    entryId: null,
    editable: true,
    ...overrides,
  };
}

function entry(overrides: Partial<TechnicalEntry> = {}): TechnicalEntry {
  return {
    id: 70,
    serviceId: 10,
    serviceName: "Tinte",
    professionalId: 5,
    professionalName: "Ana",
    template: "COLOR",
    schemaVersion: 1,
    values: { technique: "Balayage", rating: 4 },
    basedOnEntryId: null,
    createdAt: "2026-12-02T10:00:00Z",
    updatedAt: "2026-12-02T10:00:00Z",
    editable: true,
    ...overrides,
  };
}

function view(overrides: Partial<TechnicalRecordView> = {}): TechnicalRecordView {
  return {
    serviceRecordId: 1,
    clientId: 7,
    serviceRecordStatus: "OPEN",
    correctionRequired: false,
    warnBeforeCharge: false,
    slots: [slot()],
    entries: [],
    orphans: [],
    ...overrides,
  };
}

function show() {
  render(
    <I18nextProvider i18n={i18n}>
      <TechnicalRecordSection recordId={1} />
    </I18nextProvider>,
  );
}

describe("TechnicalRecordSection (HU-FTE-01 criterios 3 a 7)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    flagOn = true;
    void i18n.changeLanguage("es");
    vi.mocked(api.getTechnicalEntries).mockReset().mockResolvedValue(view());
    vi.mocked(api.saveTechnicalEntry).mockReset();
    vi.mocked(api.deleteTechnicalEntry).mockReset();
  });

  it("shows nothing without the flag, without slots or when it cannot be read", async () => {
    flagOn = false;
    show();
    expect(screen.queryByTestId("technical-record")).toBeNull();
    expect(api.getTechnicalEntries).not.toHaveBeenCalled();

    cleanup();
    flagOn = true;
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(view({ slots: [] }));
    show();
    await waitFor(() => expect(api.getTechnicalEntries).toHaveBeenCalled());
    expect(screen.queryByTestId("technical-record")).toBeNull();

    cleanup();
    vi.mocked(api.getTechnicalEntries).mockRejectedValue(new Error("403"));
    show();
    await waitFor(() => expect(api.getTechnicalEntries).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("technical-record")).toBeNull();
  });

  it("marks each service «Falta» or «Registrado» and offers the right action", async () => {
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(
      view({
        slots: [slot(), slot({ serviceId: 11, serviceName: "Mechas", entryId: 70 })],
        entries: [entry({ serviceId: 11, serviceName: "Mechas" })],
      }),
    );
    show();
    const rows = await screen.findAllByTestId("technical-slot");
    expect(within(rows[0]).getByTestId("technical-slot-missing")).toBeTruthy();
    expect(within(rows[0]).getByTestId("technical-slot-open").textContent).toBe("Cargar registro");
    expect(within(rows[1]).getByTestId("technical-slot-done")).toBeTruthy();
    expect(within(rows[1]).getByTestId("technical-slot-open").textContent).toBe("Editar registro");
    expect(rows[1].textContent).toContain("Balayage"); // a one-line summary
  });

  it("saves a record from the form, with only the filled fields, and shows it as done", async () => {
    vi.mocked(api.saveTechnicalEntry).mockResolvedValue(view({ slots: [slot({ entryId: 70 })], entries: [entry()] }));
    show();
    await userEvent.click(await screen.findByTestId("technical-slot-open"));
    await userEvent.type(screen.getByLabelText("Técnica"), "  Balayage ");
    await userEvent.click(screen.getByTestId("technical-rating-4"));
    await userEvent.click(screen.getByTestId("technical-entry-save"));

    await waitFor(() => expect(api.saveTechnicalEntry).toHaveBeenCalled());
    expect(api.saveTechnicalEntry).toHaveBeenCalledWith(1, {
      serviceId: 10,
      professionalId: 5,
      values: { technique: "Balayage", rating: 4 },
      correctionReason: undefined,
      basedOnEntryId: null,
    });
    expect(await screen.findByTestId("technical-slot-done")).toBeTruthy();
  });

  it("refuses a value that is too long with the rule and an example, before calling the server", async () => {
    show();
    await userEvent.click(await screen.findByTestId("technical-slot-open"));
    const technique = screen.getByLabelText("Técnica");
    await userEvent.click(technique);
    await userEvent.paste("x".repeat(121));
    await userEvent.click(screen.getByTestId("technical-entry-save"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("hasta 120");
    expect(alert.textContent).toContain("Ejemplo:");
    expect(technique.getAttribute("aria-invalid")).toBe("true");
    expect(api.saveTechnicalEntry).not.toHaveBeenCalled();
  });

  it("puts the server's field error under that field", async () => {
    vi.mocked(api.saveTechnicalEntry).mockRejectedValue(new Error(JSON.stringify({ error: "TECHNICAL_ENTRY_INVALID", field: "result" })));
    show();
    await userEvent.click(await screen.findByTestId("technical-slot-open"));
    await userEvent.type(screen.getByLabelText("Resultado logrado"), "Rubio");
    await userEvent.click(screen.getByTestId("technical-entry-save"));
    expect((await screen.findByRole("alert")).textContent).toContain("no es válido");
    expect(screen.getByLabelText("Resultado logrado").getAttribute("aria-invalid")).toBe("true");
  });

  it("a charged ficha: the administrator must give the reason; the professional only reads", async () => {
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(
      view({ serviceRecordStatus: "CLOSED", correctionRequired: true, slots: [slot({ entryId: 70 })], entries: [entry()] }),
    );
    vi.mocked(api.saveTechnicalEntry).mockResolvedValue(view({ serviceRecordStatus: "CLOSED", correctionRequired: true, slots: [slot({ entryId: 70 })], entries: [entry()] }));
    show();
    await userEvent.click(await screen.findByTestId("technical-slot-open"));
    expect(screen.getByTestId("technical-entry-correction")).toBeTruthy();
    await userEvent.click(screen.getByTestId("technical-entry-save"));
    expect((await screen.findAllByRole("alert")).some((a) => a.textContent?.includes("motivo de la corrección"))).toBe(true);
    expect(api.saveTechnicalEntry).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText("Motivo de la corrección"), "Error de tipeo");
    await userEvent.click(screen.getByTestId("technical-entry-save"));
    await waitFor(() => expect(api.saveTechnicalEntry).toHaveBeenCalled());
    expect(vi.mocked(api.saveTechnicalEntry).mock.calls[0][1].correctionReason).toBe("Error de tipeo");
  });

  it("a professional sees a charged ficha's record read-only", async () => {
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(
      view({ serviceRecordStatus: "CLOSED", slots: [slot({ entryId: 70, editable: false })], entries: [entry({ editable: false })] }),
    );
    show();
    const open = await screen.findByTestId("technical-slot-open");
    expect(open.textContent).toBe("Ver registro");
    await userEvent.click(open);
    expect(screen.getByTestId("technical-entry-values").textContent).toContain("Balayage");
    expect(screen.queryByTestId("technical-entry-save")).toBeNull();
  });

  it("a voided ficha says its records are kept, read-only", async () => {
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(
      view({ serviceRecordStatus: "VOIDED", slots: [slot({ entryId: 70, editable: false })], entries: [entry({ editable: false })] }),
    );
    show();
    expect(await screen.findByTestId("technical-record-voided")).toBeTruthy();
  });

  it("lists the records without a service apart and deletes one after confirming", async () => {
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(view({ slots: [], orphans: [entry({ id: 71, serviceName: "Mechas" })] }));
    vi.mocked(api.deleteTechnicalEntry).mockResolvedValue(view({ slots: [], orphans: [] }));
    show();
    const orphans = await screen.findByTestId("technical-orphans");
    expect(orphans.textContent).toContain("Registros sin servicio asociado");
    expect(orphans.textContent).toContain("Mechas");
    await userEvent.click(screen.getByTestId("technical-orphan-delete"));
    expect(api.deleteTechnicalEntry).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId("technical-orphan-delete-confirm"));
    await waitFor(() => expect(api.deleteTechnicalEntry).toHaveBeenCalledWith(1, 71, undefined));
    await waitFor(() => expect(screen.queryByTestId("technical-orphans")).toBeNull());
  });

  it("deleting an orphan of a charged ficha asks for the reason", async () => {
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(
      view({ serviceRecordStatus: "CLOSED", correctionRequired: true, slots: [], orphans: [entry({ id: 71 })] }),
    );
    vi.mocked(api.deleteTechnicalEntry).mockResolvedValue(view({ slots: [], orphans: [] }));
    show();
    await userEvent.click(await screen.findByTestId("technical-orphan-delete"));
    await userEvent.click(screen.getByTestId("technical-orphan-delete-confirm"));
    expect((await screen.findAllByRole("alert")).some((a) => a.textContent?.includes("motivo"))).toBe(true);
    expect(api.deleteTechnicalEntry).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText("Motivo de la corrección"), "Ya no aplica");
    await userEvent.click(screen.getByTestId("technical-orphan-delete-confirm"));
    await waitFor(() => expect(api.deleteTechnicalEntry).toHaveBeenCalledWith(1, 71, "Ya no aplica"));
  });

  it("the Libre template has free notes, no rating", async () => {
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(view({ slots: [slot({ template: "LIBRE" })] }));
    show();
    await userEvent.click(await screen.findByTestId("technical-slot-open"));
    expect(screen.getByLabelText("Notas")).toBeTruthy();
    expect(screen.queryByTestId("technical-rating")).toBeNull();
    expect(screen.queryByLabelText("Técnica")).toBeNull();
  });
});
