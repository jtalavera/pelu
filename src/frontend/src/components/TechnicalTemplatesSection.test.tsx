import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/technicalRecord";
import type { TechnicalTemplatesView } from "../api/technicalRecord";
import i18n from "../i18n";
import { TechnicalTemplatesSection, useTechnicalTemplates } from "./TechnicalTemplatesSection";

let flagOn = true;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) => flagOn && key === "TECHNICAL_RECORD",
  useFeatureFlagsReady: () => true,
}));
vi.mock("../api/technicalRecord", async (orig) => ({
  ...(await orig<typeof import("../api/technicalRecord")>()),
  getTechnicalTemplates: vi.fn(),
  saveTechnicalTemplates: vi.fn(),
}));

function view(overrides: Partial<TechnicalTemplatesView> = {}): TechnicalTemplatesView {
  return {
    categories: [
      { id: 1, name: "Coloración", active: true, template: null, suggestion: "COLOR" },
      { id: 2, name: "Corte", active: true, template: null, suggestion: null },
      { id: 3, name: "Peinados", active: true, template: "LIBRE", suggestion: null },
    ],
    availableTemplates: ["COLOR", "LIBRE"],
    warnBeforeCharge: false,
    ...overrides,
  };
}

/** What Catálogo › Servicios does (HU-136): the hook loads the data, the strip draws it, and `ready` says when the list may draw. */
function Host() {
  const data = useTechnicalTemplates(true);
  return (
    <>
      <span data-testid="host-ready">{data.ready ? "ready" : "waiting"}</span>
      <TechnicalTemplatesSection data={data} />
    </>
  );
}

function show() {
  render(
    <I18nextProvider i18n={i18n}>
      <Host />
    </I18nextProvider>,
  );
}

/** The strip is always there; the categories live in the dialog «Asignar plantillas» (HU-134). */
async function openDialog() {
  await userEvent.click(await screen.findByTestId("technical-templates-open"));
  return screen.findByTestId("technical-templates-dialog");
}

describe("TechnicalTemplatesSection (HU-FTE-01 criterios 1, 2 y 8)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    flagOn = true;
    void i18n.changeLanguage("es");
    vi.mocked(api.getTechnicalTemplates).mockReset().mockResolvedValue(view());
    vi.mocked(api.saveTechnicalTemplates).mockReset().mockImplementation(async (b) =>
      view({ warnBeforeCharge: b.warnBeforeCharge ?? false }),
    );
  });

  it("renders nothing with the flag off or when it cannot be read", async () => {
    flagOn = false;
    show();
    expect(screen.queryByTestId("technical-templates")).toBeNull();
    expect(api.getTechnicalTemplates).not.toHaveBeenCalled();

    cleanup();
    flagOn = true;
    vi.mocked(api.getTechnicalTemplates).mockRejectedValue(new Error("403"));
    show();
    await waitFor(() => expect(api.getTechnicalTemplates).toHaveBeenCalled());
    expect(screen.queryByTestId("technical-templates")).toBeNull();
  });

  it("lists each category with its template, only the available ones as options", async () => {
    show();
    await openDialog();
    const select = (await screen.findByTestId("technical-template-select-3")) as HTMLSelectElement;
    expect(select.value).toBe("LIBRE");
    expect((screen.getByTestId("technical-template-select-2") as HTMLSelectElement).value).toBe("");
    const options = [...select.options].map((o) => o.textContent);
    expect(options).toEqual(["Sin registro técnico", "Color", "Libre"]);
  });

  it("proposes a template from the name and the suggestion fills the choice", async () => {
    show();
    await openDialog();
    expect(await screen.findByText("Sugerida: Color")).toBeTruthy();
    expect(screen.queryByTestId("technical-template-accept-2")).toBeNull(); // no suggestion for «Corte»
    await userEvent.click(screen.getByTestId("technical-template-accept-1"));
    expect((screen.getByTestId("technical-template-select-1") as HTMLSelectElement).value).toBe("COLOR");
    expect(screen.queryByTestId("technical-template-accept-1")).toBeNull(); // nothing left to propose
  });

  it("saves only what changed, with null to clear a template", async () => {
    show();
    await openDialog();
    await userEvent.selectOptions(await screen.findByTestId("technical-template-select-2"), "COLOR");
    await userEvent.selectOptions(screen.getByTestId("technical-template-select-3"), "");
    await userEvent.click(screen.getByTestId("technical-templates-save"));
    await waitFor(() => expect(api.saveTechnicalTemplates).toHaveBeenCalled());
    expect(vi.mocked(api.saveTechnicalTemplates).mock.calls[0][0]).toEqual({
      assignments: [
        { categoryId: 2, template: "COLOR" },
        { categoryId: 3, template: null },
      ],
      warnBeforeCharge: false,
    });
    expect(await screen.findByTestId("technical-templates-saved")).toBeTruthy();
  });

  it("the save button waits for a change, and the warning switch is saved with it", async () => {
    show();
    await openDialog();
    const save = (await screen.findByTestId("technical-templates-save")) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await userEvent.click(screen.getByTestId("technical-warn-switch"));
    expect(save.disabled).toBe(false);
    await userEvent.click(save);
    await waitFor(() => expect(api.saveTechnicalTemplates).toHaveBeenCalled());
    expect(vi.mocked(api.saveTechnicalTemplates).mock.calls[0][0]).toEqual({ assignments: [], warnBeforeCharge: true });
  });

  it("shows the API error in red", async () => {
    vi.mocked(api.saveTechnicalTemplates).mockRejectedValue(new Error(JSON.stringify({ error: "TECHNICAL_TEMPLATE_NOT_AVAILABLE" })));
    show();
    await openDialog();
    await userEvent.click(await screen.findByTestId("technical-warn-switch"));
    await userEvent.click(screen.getByTestId("technical-templates-save"));
    expect((await screen.findByTestId("technical-templates-error")).textContent).toContain("todavía no está disponible");
  });

  it("the strip says how many categories have a template and how many are only suggested (HU-134 AC1)", async () => {
    show();
    const summary = await screen.findByTestId("technical-templates-summary");
    expect(summary.textContent).toContain("1 de 3 categorías tienen plantilla");
    expect(summary.textContent).toContain("Sugerencias pendientes: 1");
    expect(screen.queryByTestId("technical-templates-dialog")).toBeNull(); // closed until asked for
  });

  it("with no template at all it invites to assign one (HU-134 AC1)", async () => {
    vi.mocked(api.getTechnicalTemplates).mockResolvedValue(
      view({ categories: [{ id: 2, name: "Corte", active: true, template: null, suggestion: null }] }),
    );
    show();
    expect((await screen.findByTestId("technical-templates-summary")).textContent).toContain("Ninguna categoría tiene plantilla");
  });

  it("cancelling discards what was chosen and saving closes the dialog with a confirmation (HU-134 AC3, AC4)", async () => {
    show();
    await openDialog();
    await userEvent.selectOptions(screen.getByTestId("technical-template-select-2"), "COLOR");
    await userEvent.click(screen.getByTestId("technical-templates-cancel"));
    expect(screen.queryByTestId("technical-templates-dialog")).toBeNull();
    expect(api.saveTechnicalTemplates).not.toHaveBeenCalled();

    await openDialog();
    expect((screen.getByTestId("technical-template-select-2") as HTMLSelectElement).value).toBe("");
    await userEvent.selectOptions(screen.getByTestId("technical-template-select-2"), "COLOR");
    await userEvent.click(screen.getByTestId("technical-templates-save"));
    await waitFor(() => expect(screen.queryByTestId("technical-templates-dialog")).toBeNull());
    expect(await screen.findByTestId("technical-templates-saved")).toBeTruthy();
  });

  it("HU-136: the screen is not ready until the data answers, then the strip is already there", async () => {
    let resolve!: (v: TechnicalTemplatesView) => void;
    vi.mocked(api.getTechnicalTemplates).mockReturnValue(new Promise((r) => (resolve = r)));
    show();
    expect(screen.getByTestId("host-ready").textContent).toBe("waiting");
    expect(screen.queryByTestId("technical-templates")).toBeNull();

    resolve(view());
    await waitFor(() => expect(screen.getByTestId("host-ready").textContent).toBe("ready"));
    expect(screen.getByTestId("technical-templates")).toBeTruthy();
  });

  it("HU-136: when the data cannot be read the screen is ready anyway, without the strip", async () => {
    vi.mocked(api.getTechnicalTemplates).mockRejectedValue(new Error("403"));
    show();
    await waitFor(() => expect(screen.getByTestId("host-ready").textContent).toBe("ready"));
    expect(screen.queryByTestId("technical-templates")).toBeNull();
  });

  it("HU-136: with the flag off the screen is ready at once and nothing is requested", () => {
    flagOn = false;
    show();
    expect(screen.getByTestId("host-ready").textContent).toBe("ready");
    expect(api.getTechnicalTemplates).not.toHaveBeenCalled();
  });
});
