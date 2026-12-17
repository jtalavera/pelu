import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import i18n from "../i18n";
import { TenantFiscalDataSection } from "./TenantFiscalDataSection";

const api = { get: vi.fn(), save: vi.fn() };
vi.mock("../api/platformTenants", () => ({
  getTenantFiscalData: (...a: unknown[]) => api.get(...a),
  saveTenantFiscalData: (...a: unknown[]) => api.save(...a),
}));
vi.mock("../hooks/useLocalitySearch", () => ({
  useLocalitySearch: () => ({ search: vi.fn(), options: [], loading: false }),
}));

const filled = {
  ruc: "80000005-6",
  taxpayerType: "LEGAL_ENTITY",
  economicActivityCode: "96021",
  economicActivityDescription: "Peluquería",
  sifenDepartmentCode: "11",
  sifenDepartmentName: "ALTO PARANA",
  sifenCityCode: "1",
  sifenCityName: "CIUDAD DEL ESTE",
  lastChangedAt: "2026-12-01T10:00:00Z",
  lastChangedBy: "root@flowbit.com",
};
const empty = {
  ruc: null,
  taxpayerType: null,
  economicActivityCode: null,
  economicActivityDescription: null,
  sifenDepartmentCode: null,
  sifenDepartmentName: null,
  sifenCityCode: null,
  sifenCityName: null,
  lastChangedAt: null,
  lastChangedBy: null,
};

function renderSection() {
  return render(
    <I18nextProvider i18n={i18n}>
      <TenantFiscalDataSection tenantId={7} tenantName="Salón Bella" dateLocale="en-US" />
    </I18nextProvider>,
  );
}

const serverError = (code: string) => new Error(JSON.stringify({ error: code }));

describe("TenantFiscalDataSection (Platform Admin)", () => {
  beforeEach(() => {
    void i18n.changeLanguage("en");
    api.get.mockReset().mockResolvedValue(filled);
    api.save.mockReset();
  });
  afterEach(() => cleanup());

  it("shows the salon's fiscal data read-only with who changed it last", async () => {
    renderSection();
    expect((await screen.findByTestId("tenant-fiscal-ruc")).textContent).toBe("80000005-6");
    expect(screen.getByTestId("tenant-fiscal-taxpayer").textContent).toBe("Legal entity");
    expect(screen.getByTestId("tenant-fiscal-locality").textContent).toBe("ALTO PARANA · CIUDAD DEL ESTE");
    expect(screen.getByTestId("tenant-fiscal-last-change").textContent).toContain("root@flowbit.com");
    expect(api.get).toHaveBeenCalledWith(7);
    expect(screen.queryByTestId("tenant-fiscal-form")).toBeNull();
  });

  it("says «Not set» for missing values and shows no last change", async () => {
    api.get.mockResolvedValue(empty);
    renderSection();
    expect((await screen.findByTestId("tenant-fiscal-ruc")).textContent).toBe("Not set");
    expect(screen.queryByTestId("tenant-fiscal-last-change")).toBeNull();
  });

  it("opens the editing dialog with the current values and saves the trimmed reason", async () => {
    api.save.mockResolvedValue({ ...filled, ruc: "80000010-1", lastChangedBy: "me@flowbit.com" });
    renderSection();
    await userEvent.click(await screen.findByTestId("tenant-fiscal-edit"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Tax data · Salón Bella")).toBeTruthy();
    const ruc = within(dialog).getByLabelText("RUC") as HTMLInputElement;
    expect(ruc.value).toBe("80000005-6");
    await userEvent.clear(ruc);
    await userEvent.type(ruc, "80000010-1");
    await userEvent.type(within(dialog).getByLabelText("Reason for the change"), "  Corrección  ");
    await userEvent.click(screen.getByTestId("tenant-fiscal-save"));
    expect(api.save).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ ruc: "80000010-1", taxpayerType: "LEGAL_ENTITY", reason: "Corrección" }),
    );
    expect((await screen.findByTestId("tenant-fiscal-ruc")).textContent).toBe("80000010-1");
    expect(screen.getByTestId("tenant-fiscal-saved")).toBeTruthy();
  });

  it("a malformed RUC is refused inline, with an example, without calling the server", async () => {
    renderSection();
    await userEvent.click(await screen.findByTestId("tenant-fiscal-edit"));
    const dialog = await screen.findByRole("dialog");
    const ruc = within(dialog).getByLabelText("RUC");
    await userEvent.clear(ruc);
    await userEvent.type(ruc, "abc");
    await userEvent.click(screen.getByTestId("tenant-fiscal-save"));
    const error = await within(dialog).findByText(/80000005-6/, { selector: "[role='alert']" });
    expect(error).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
  });

  it("a server refusal of the reason is shown under the field", async () => {
    api.save.mockRejectedValue(serverError("FISCAL_REASON_TOO_LONG"));
    renderSection();
    await userEvent.click(await screen.findByTestId("tenant-fiscal-edit"));
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByTestId("tenant-fiscal-save"));
    expect(await screen.findByText(/up to 500 characters/, { selector: "[role='alert']" })).toBeTruthy();
  });
});
