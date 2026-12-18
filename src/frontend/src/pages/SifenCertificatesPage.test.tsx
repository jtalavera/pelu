import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import SifenCertificatesPage from "./SifenCertificatesPage";

const femmeJsonMock = vi.fn();
const femmePostJsonMock = vi.fn();

vi.mock("../api/femmeClient", () => ({
  femmeJson: (...args: unknown[]) => femmeJsonMock(...args),
  femmePostJson: (...args: unknown[]) => femmePostJsonMock(...args),
}));

vi.mock("../hooks/useMe", () => ({
  useMe: () => ({
    me: {
      userId: 1,
      tenantId: 1,
      email: "isabelzymanscki@gmail.com",
      role: "ADMIN",
      professionalId: null,
    },
    loading: false,
  }),
}));

let sifenFlagEnabled = false;
let flagsLoading = false;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlagsState: () => ({
    flags: { SIFEN_ELECTRONIC_INVOICING: sifenFlagEnabled },
    loading: flagsLoading,
    error: null,
    refetch: vi.fn(),
  }),
}));

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <MemoryRouter>
          <SifenCertificatesPage />
        </MemoryRouter>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("SifenCertificatesPage", () => {
  beforeEach(() => {
    void i18n.changeLanguage("es");
    sifenFlagEnabled = false;
    flagsLoading = false;
    femmeJsonMock.mockReset();
    femmePostJsonMock.mockReset();
    // Default: no voidings (the page always gets the paged envelope with counts from the server).
    femmeJsonMock.mockImplementation((path: string) =>
      Promise.resolve(
        path.startsWith("/api/sifen/number-voiding")
          ? {
              content: [],
              page: 0,
              size: 10,
              totalElements: 0,
              totalPages: 0,
              pendingCount: 0,
              soonestPendingDeadline: null,
              counts: { action: 0, approved: 0, resolved: 0, all: 0 },
              overdueActionCount: 0,
              soonestActionDeadline: null,
            }
          : [],
      ),
    );
  });

  afterEach(() => {
    cleanup();
  });

  it("shows a 'feature not enabled' message and no upload form when the SIFEN flag is off", async () => {
    renderPage();
    expect(
      await screen.findByText(
        "La facturación electrónica (SIFEN) no está habilitada para tu negocio.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("Cargar nuevo certificado y clave")).toBeNull();
  });

  // The certificate and the CSC are loaded by the platform's root user, never by the salon's admin.
  it("a tenant admin with SIFEN enabled sees the certificate and CSC tabs read-only (no upload, no CSC form)", async () => {
    sifenFlagEnabled = true;
    renderPage();

    expect(await screen.findByTestId("sifen-certificate-readonly-note")).toBeTruthy();
    expect(screen.queryByTestId("sifen-certificate-upload-section")).toBeNull();
    expect(screen.queryByText("Cargar nuevo certificado y clave")).toBeNull();
    expect(femmePostJsonMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByTestId("sifen-fold-csc"));
    expect(await screen.findByTestId("sifen-csc-readonly-note")).toBeTruthy();
    expect(screen.queryByTestId("sifen-csc-form-card")).toBeNull();
  });

  // ── HU-80: resolve a rejected voiding outside the app ───────────────────────────────────────
  type VoidingRow = Record<string, unknown>;
  function voidingRow(over: VoidingRow): VoidingRow {
    return {
      id: 5,
      documentType: "FACTURA",
      rangeFrom: 10000,
      rangeTo: 10000,
      reason: "Factura rechazada por SIFEN; la numeración no será reutilizada.",
      status: "REJECTED",
      deadlineDate: "2026-11-15",
      message: "Número de timbrado no corresponde al contribuyente",
      invoiceId: 1,
      supersededByApproved: false,
      rejectionKind: "STAMP_NOT_OWNED",
      resolutionReasonCode: null,
      resolutionDetail: null,
      resolvedAt: null,
      resolvedBy: null,
      ...over,
    };
  }
  async function openVoidingWith(rows: VoidingRow[]) {
    sifenFlagEnabled = true;
    femmeJsonMock.mockImplementation((path: string) =>
      Promise.resolve(
        path.startsWith("/api/sifen/number-voiding")
          ? {
              content: rows,
              page: 0,
              size: 10,
              totalElements: rows.length,
              totalPages: 1,
              pendingCount: 0,
              soonestPendingDeadline: null,
              counts: { action: 2, approved: 1, resolved: 3, all: rows.length + 3 },
              overdueActionCount: 1,
              soonestActionDeadline: "2026-12-30",
            }
          : [],
      ),
    );
    renderPage();
    // «Numeración inutilizada» is the first fold and opens by itself (HU-82).
    await screen.findAllByTestId("sifen-number-voiding-row");
  }

  /** HU-84: «Marcar como resuelta» and «Reabrir» live in the row's «⋯» menu. */
  async function openRowMenu(row: HTMLElement) {
    await userEvent.click(within(row).getByTestId("sifen-number-voiding-more"));
  }

  it("HU-80 · una inutilización rechazada por timbrado explica la causa y ofrece 'Marcar como resuelta'", async () => {
    await openVoidingWith([
      voidingRow({}),
      voidingRow({ id: 6, rangeFrom: 10001, rangeTo: 10001, status: "PENDING", message: null, rejectionKind: null }),
    ]);
    const [rejected, pending] = screen.getAllByTestId("sifen-number-voiding-row");

    // HU-84: the row carries a one-line hint with the link; the full steps open with «Enviar a SIFEN».
    const hint = within(rejected).getByTestId("sifen-number-voiding-stamp-hint");
    expect(hint.textContent).toContain("no pertenece al RUC del salón");
    expect(within(hint).getByRole("link", { name: "Revisar timbrado" }).getAttribute("href")).toBe(
      "/app/settings/fiscal-stamp",
    );
    expect(within(pending).queryByTestId("sifen-number-voiding-stamp-hint")).toBeNull();

    await userEvent.click(within(rejected).getByTestId("sifen-number-voiding-submit"));
    const dialog = await screen.findByRole("dialog");
    const help = within(dialog).getByTestId("sifen-number-voiding-stamp-help");
    expect(within(help).getByText(/no pertenece al RUC de tu salón/)).toBeTruthy();
    expect(within(help).getAllByRole("listitem")).toHaveLength(2);
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // «Marcar como resuelta» is in the menu of a rejected row; a pending one has no menu at all.
    await openRowMenu(rejected);
    expect(await screen.findByTestId("sifen-number-voiding-resolve")).toBeTruthy();
    expect(within(pending).queryByTestId("sifen-number-voiding-more")).toBeNull();
  });

  it("HU-80 · el diálogo exige un detalle de 10 caracteres y guarda motivo y detalle", async () => {
    await openVoidingWith([voidingRow({})]);
    await openRowMenu(screen.getByTestId("sifen-number-voiding-row"));
    await userEvent.click(await screen.findByTestId("sifen-number-voiding-resolve"));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/No envía nada a SIFEN/)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("radio", { name: /No corresponde reportarla/ }));
    await userEvent.type(within(dialog).getByLabelText("Detalle"), "corto");
    await userEvent.click(within(dialog).getByTestId("sifen-number-voiding-resolve-confirm"));
    expect(document.getElementById("resolve-detail-err")?.textContent).toContain("al menos 10 caracteres");
    expect(femmePostJsonMock).not.toHaveBeenCalled();

    femmePostJsonMock.mockResolvedValue({});
    await userEvent.clear(within(dialog).getByLabelText("Detalle"));
    await userEvent.type(within(dialog).getByLabelText("Detalle"), "Datos de demostración del salón");
    await userEvent.click(within(dialog).getByTestId("sifen-number-voiding-resolve-confirm"));

    await waitFor(() =>
      expect(femmePostJsonMock).toHaveBeenCalledWith("/api/sifen/number-voiding/5/resolve", {
        reasonCode: "NOT_APPLICABLE",
        detail: "Datos de demostración del salón",
      }),
    );
  });

  it("HU-80 · una resuelta manualmente muestra quién, cuándo y por qué, no se puede enviar y se puede reabrir", async () => {
    await openVoidingWith([
      voidingRow({
        status: "RESOLVED_MANUALLY",
        rejectionKind: null,
        resolutionReasonCode: "ALREADY_REPORTED",
        resolutionDetail: "Ya la reporté desde el portal e-Kuatia",
        resolvedAt: "2026-12-17T14:00:00Z",
        resolvedBy: "Tania Nuñez",
      }),
    ]);
    const row = screen.getByTestId("sifen-number-voiding-row");
    expect(within(row).getByText("Resuelta manualmente")).toBeTruthy();
    const info = within(row).getByTestId("sifen-number-voiding-resolved-info").textContent ?? "";
    expect(info).toContain("Tania Nuñez");
    expect(info).toContain("Ya la reporté desde el portal e-Kuatia");
    expect(within(row).queryByRole("button", { name: "Enviar a SIFEN" })).toBeNull();

    femmePostJsonMock.mockResolvedValue({});
    await openRowMenu(row);
    await userEvent.click(await screen.findByTestId("sifen-number-voiding-reopen"));
    await waitFor(() =>
      expect(femmePostJsonMock).toHaveBeenCalledWith("/api/sifen/number-voiding/5/reopen", {}),
    );
  });

  it("HU-80 · si SIFEN no responde, avisa que es temporal y el botón pasa a 'Reintentar envío'", async () => {
    await openVoidingWith([voidingRow({ status: "PENDING", message: null, rejectionKind: null })]);
    femmePostJsonMock.mockRejectedValue(new Error("SIFEN_NUMBER_VOIDING_NO_RESPONSE"));
    await userEvent.click(screen.getByRole("button", { name: "Enviar a SIFEN" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByTestId("sifen-number-voiding-send-confirm"));

    const notice = await within(dialog).findByTestId("sifen-number-voiding-no-response");
    expect(notice.textContent).toContain("Es temporal");
    expect(within(dialog).getByRole("button", { name: "Reintentar envío" })).toBeTruthy();
    // The dialog stays open and the row's own button reads «Reintentar envío» too.
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByTestId("sifen-number-voiding-submit").textContent).toBe("Reintentar envío");
  });

  // ── HU-84: compact list ─────────────────────────────────────────────────────────────────────
  it("HU-84 · muestra el resumen de lo que hay para resolver y el número de cada pestaña", async () => {
    await openVoidingWith([voidingRow({})]);
    const summary = screen.getByTestId("sifen-number-voiding-summary").textContent ?? "";
    expect(summary).toContain("2 para resolver");
    expect(summary).toContain("1 con plazo vencido");
    expect(summary).toContain("próximo vencimiento");
    expect(screen.getByTestId("sifen-number-voiding-tab-ACTION-count").textContent).toBe("2");
    expect(screen.getByTestId("sifen-number-voiding-tab-ALL-count").textContent).toBe("4");
    // The fold's badge is what is left to do.
    expect(screen.getByTestId("sifen-fold-numberVoiding-count").textContent).toBe("2");
    // The manual voiding has a primary button, not a link under the list.
    expect(screen.getByTestId("sifen-number-voiding-manual-open").textContent).toContain("Inutilizar números");
  });

  it("HU-84 · abre en «Para resolver» y cada pestaña pide su filtro al servidor, desde la página 1", async () => {
    await openVoidingWith([voidingRow({})]);
    const calls = () =>
      femmeJsonMock.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith("/api/sifen/number-voiding"));
    const lastCall = () => {
      const all = calls();
      return all[all.length - 1] ?? "";
    };
    expect(lastCall()).toContain("filter=ACTION");
    expect(screen.getByTestId("sifen-number-voiding-tab-ACTION").getAttribute("aria-selected")).toBe("true");

    await userEvent.click(screen.getByTestId("sifen-number-voiding-tab-RESOLVED"));
    await waitFor(() => expect(lastCall()).toContain("filter=RESOLVED"));
    expect(lastCall()).toContain("page=0");
    await userEvent.click(screen.getByTestId("sifen-number-voiding-tab-ALL"));
    await waitFor(() => expect(lastCall()).toContain("filter=ALL"));
  });

  it("HU-84 · el buscador filtra al enviar (Enter incluido) y no antes", async () => {
    await openVoidingWith([voidingRow({})]);
    const calls = () =>
      femmeJsonMock.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith("/api/sifen/number-voiding"));
    const lastCall = () => {
      const all = calls();
      return all[all.length - 1] ?? "";
    };
    const before = calls().length;
    await userEvent.type(screen.getByTestId("sifen-number-voiding-search"), "10001");
    expect(calls().length).toBe(before);
    await userEvent.type(screen.getByTestId("sifen-number-voiding-search"), "{Enter}");
    await waitFor(() => expect(lastCall()).toContain("q=10001"));
  });

  it("HU-84 · «Enviar a SIFEN» pide el motivo en un diálogo, valida 5 caracteres y lo envía", async () => {
    await openVoidingWith([voidingRow({ status: "PENDING", message: null, rejectionKind: null, reason: "" })]);
    // No inline textarea in the list any more.
    expect(screen.queryByLabelText("Motivo")).toBeNull();
    await userEvent.click(screen.getByTestId("sifen-number-voiding-submit"));
    const dialog = await screen.findByRole("dialog");

    await userEvent.type(within(dialog).getByLabelText("Motivo"), "ab");
    await userEvent.click(within(dialog).getByTestId("sifen-number-voiding-send-confirm"));
    expect(await within(dialog).findByText("Ingresá un motivo de al menos 5 caracteres.")).toBeTruthy();
    expect(femmePostJsonMock).not.toHaveBeenCalled();

    femmePostJsonMock.mockResolvedValue({});
    await userEvent.clear(within(dialog).getByLabelText("Motivo"));
    await userEvent.type(within(dialog).getByLabelText("Motivo"), "Numeración saltada por un error");
    await userEvent.click(within(dialog).getByTestId("sifen-number-voiding-send-confirm"));
    await waitFor(() =>
      expect(femmePostJsonMock).toHaveBeenCalledWith("/api/sifen/number-voiding/5/submit", {
        reason: "Numeración saltada por un error",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("HU-84 · «Inutilizar números» abre el diálogo y anticipa cuántos números se inutilizan", async () => {
    await openVoidingWith([voidingRow({})]);
    await userEvent.click(screen.getByTestId("sifen-number-voiding-manual-open"));
    const dialog = await screen.findByRole("dialog");
    expect(screen.queryByTestId("sifen-number-voiding-manual-preview")).toBeNull();
    await userEvent.type(within(dialog).getByLabelText(/Desde/), "10020");
    await userEvent.type(within(dialog).getByLabelText(/Hasta/), "10024");
    expect(screen.getByTestId("sifen-number-voiding-manual-preview").textContent).toBe(
      "Se inutilizarán 5 números: 10020 a 10024",
    );
    await userEvent.clear(within(dialog).getByLabelText(/Hasta/));
    await userEvent.type(within(dialog).getByLabelText(/Hasta/), "10020");
    expect(screen.getByTestId("sifen-number-voiding-manual-preview").textContent).toBe(
      "Se inutilizará 1 número: 10020",
    );
  });

  it("HU-84 · una pestaña vacía dice qué falta, y una búsqueda sin resultados lo dice distinto", async () => {
    sifenFlagEnabled = true;
    femmeJsonMock.mockImplementation((path: string) =>
      Promise.resolve(
        path.startsWith("/api/sifen/number-voiding")
          ? {
              content: [],
              page: 0,
              size: 10,
              totalElements: 0,
              totalPages: 0,
              pendingCount: 0,
              soonestPendingDeadline: null,
              counts: { action: 0, approved: 0, resolved: 0, all: 0 },
              overdueActionCount: 0,
              soonestActionDeadline: null,
            }
          : [],
      ),
    );
    renderPage();
    expect((await screen.findByTestId("sifen-number-voiding-empty")).textContent).toBe(
      "No hay inutilizaciones para resolver.",
    );
    expect(screen.queryByTestId("sifen-number-voiding-summary")).toBeNull();
    await userEvent.type(screen.getByTestId("sifen-number-voiding-search"), "zzz{Enter}");
    await waitFor(() =>
      expect(screen.getByTestId("sifen-number-voiding-empty").textContent).toBe(
        "Ninguna inutilización coincide con la búsqueda.",
      ),
    );
  });
});
