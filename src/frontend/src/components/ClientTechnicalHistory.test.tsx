import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import * as api from "../api/technicalRecord";
import type { TechnicalHistoryItem, TechnicalHistoryPage } from "../api/technicalRecord";
import { ClientTechnicalHistory } from "./ClientTechnicalHistory";

vi.mock("../api/professionalOptions", () => ({
  fetchProfessionalOptions: vi.fn().mockResolvedValue([{ id: 5, fullName: "Ana", active: true }]),
}));
vi.mock("../api/technicalRecord", async (orig) => ({
  ...(await orig<typeof import("../api/technicalRecord")>()),
  getClientTechnicalHistoryPage: vi.fn(),
}));

const item = (over: Partial<TechnicalHistoryItem> = {}): TechnicalHistoryItem => ({
  entryId: 1,
  serviceRecordId: 9,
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
    blocks: [{ zone: "ROOT", components: [{ name: "Majirel 7.1", quantity: 30, unit: "g" }] }],
  },
  unavailableProductIds: [],
  ...over,
});

const pageOf = (content: TechnicalHistoryItem[], over: Partial<TechnicalHistoryPage> = {}): TechnicalHistoryPage => ({
  content,
  page: 0,
  size: 5,
  totalElements: content.length,
  totalPages: content.length ? 1 : 0,
  ...over,
});

function renderIt() {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <ClientTechnicalHistory clientId={4} />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("ClientTechnicalHistory (HU-FTE-04)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("es");
    vi.mocked(api.getClientTechnicalHistoryPage).mockReset();
  });
  afterEach(() => cleanup());

  it("muestra cada visita con servicio, profesional, fórmula y resultado", async () => {
    vi.mocked(api.getClientTechnicalHistoryPage).mockResolvedValue(pageOf([item()]));
    renderIt();
    const entry = await screen.findByTestId("technical-history-entry");
    expect(entry.textContent).toMatch(new RegExp("Tinte"));
    expect(entry.textContent).toMatch(new RegExp("Ana"));
    expect(entry.textContent).toMatch(new RegExp("Majirel 7.1"));
    expect(entry.textContent).toMatch(new RegExp("Rubio ceniza"));
  });

  it("sin registros muestra el estado vacío", async () => {
    vi.mocked(api.getClientTechnicalHistoryPage).mockResolvedValue(pageOf([]));
    renderIt();
    expect((await screen.findByTestId("technical-history-empty")).textContent).toMatch(/Todavía no hay registros/);
  });

  it("filtrar por profesional vuelve a pedir la primera página con el filtro", async () => {
    vi.mocked(api.getClientTechnicalHistoryPage).mockResolvedValue(pageOf([item()]));
    renderIt();
    await screen.findByTestId("technical-history-entry");
    await waitFor(() => expect(screen.getByRole("option", { name: "Ana" })).toBeTruthy());
    await userEvent.selectOptions(screen.getByLabelText("Profesional"), "5");
    await waitFor(() =>
      expect(api.getClientTechnicalHistoryPage).toHaveBeenLastCalledWith(4, {
        template: undefined,
        professionalId: 5,
        page: 0,
        size: 5,
      }),
    );
  });

  it("con varias páginas pagina hacia la siguiente", async () => {
    vi.mocked(api.getClientTechnicalHistoryPage).mockResolvedValue(pageOf([item()], { totalElements: 6, totalPages: 2 }));
    renderIt();
    await screen.findByTestId("technical-history-entry");
    await userEvent.click(screen.getByRole("button", { name: /Siguiente/ }));
    await waitFor(() =>
      expect(api.getClientTechnicalHistoryPage).toHaveBeenLastCalledWith(4, expect.objectContaining({ page: 1 })),
    );
  });
});
