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
    femmeJsonMock.mockResolvedValue([]);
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
            }
          : [],
      ),
    );
    renderPage();
    await userEvent.click(await screen.findByTestId("sifen-fold-numberVoiding"));
    await screen.findAllByTestId("sifen-number-voiding-row");
  }

  it("HU-80 · una inutilización rechazada por timbrado explica la causa y ofrece 'Marcar como resuelta'", async () => {
    await openVoidingWith([
      voidingRow({}),
      voidingRow({ id: 6, rangeFrom: 10001, rangeTo: 10001, status: "PENDING", message: null, rejectionKind: null }),
    ]);
    const [rejected, pending] = screen.getAllByTestId("sifen-number-voiding-row");

    const help = within(rejected).getByTestId("sifen-number-voiding-stamp-help");
    expect(within(help).getByText(/no pertenece al RUC de tu salón/)).toBeTruthy();
    expect(within(help).getByRole("link", { name: "Revisar timbrado" }).getAttribute("href")).toBe(
      "/app/settings/fiscal-stamp",
    );
    expect(within(rejected).getByTestId("sifen-number-voiding-resolve")).toBeTruthy();
    // A pending one has nothing to explain and cannot be declared resolved.
    expect(within(pending).queryByTestId("sifen-number-voiding-stamp-help")).toBeNull();
    expect(within(pending).queryByTestId("sifen-number-voiding-resolve")).toBeNull();
  });

  it("HU-80 · el diálogo exige un detalle de 10 caracteres y guarda motivo y detalle", async () => {
    await openVoidingWith([voidingRow({})]);
    await userEvent.click(screen.getByTestId("sifen-number-voiding-resolve"));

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
    await userEvent.click(within(row).getByTestId("sifen-number-voiding-reopen"));
    await waitFor(() =>
      expect(femmePostJsonMock).toHaveBeenCalledWith("/api/sifen/number-voiding/5/reopen", {}),
    );
  });

  it("HU-80 · si SIFEN no responde, avisa que es temporal y el botón pasa a 'Reintentar envío'", async () => {
    await openVoidingWith([voidingRow({ status: "PENDING", message: null, rejectionKind: null })]);
    femmePostJsonMock.mockRejectedValue(new Error("SIFEN_NUMBER_VOIDING_NO_RESPONSE"));
    await userEvent.click(screen.getByRole("button", { name: "Enviar a SIFEN" }));

    const notice = await screen.findByTestId("sifen-number-voiding-no-response");
    expect(notice.textContent).toContain("Es temporal");
    expect(screen.getByRole("button", { name: "Reintentar envío" })).toBeTruthy();
  });
});
