import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/technicalRecord";
import type { TechnicalTemplatesView } from "../api/technicalRecord";
import i18n from "../i18n";
import { TechnicalTemplatesSection } from "./TechnicalTemplatesSection";

let flagOn = true;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) => flagOn && key === "TECHNICAL_RECORD",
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

function show() {
  render(
    <I18nextProvider i18n={i18n}>
      <TechnicalTemplatesSection />
    </I18nextProvider>,
  );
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
    const select = (await screen.findByTestId("technical-template-select-3")) as HTMLSelectElement;
    expect(select.value).toBe("LIBRE");
    expect((screen.getByTestId("technical-template-select-2") as HTMLSelectElement).value).toBe("");
    const options = [...select.options].map((o) => o.textContent);
    expect(options).toEqual(["Sin registro técnico", "Color", "Libre"]);
  });

  it("proposes a template from the name and the suggestion fills the choice", async () => {
    show();
    expect(await screen.findByText("Sugerida: Color")).toBeTruthy();
    expect(screen.queryByTestId("technical-template-accept-2")).toBeNull(); // no suggestion for «Corte»
    await userEvent.click(screen.getByTestId("technical-template-accept-1"));
    expect((screen.getByTestId("technical-template-select-1") as HTMLSelectElement).value).toBe("COLOR");
    expect(screen.queryByTestId("technical-template-accept-1")).toBeNull(); // nothing left to propose
  });

  it("saves only what changed, with null to clear a template", async () => {
    show();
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
    await userEvent.click(await screen.findByTestId("technical-warn-switch"));
    await userEvent.click(screen.getByTestId("technical-templates-save"));
    expect((await screen.findByTestId("technical-templates-error")).textContent).toContain("todavía no está disponible");
  });
});
