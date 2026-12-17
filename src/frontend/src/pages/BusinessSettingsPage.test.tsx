import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import BusinessSettingsPage from "./BusinessSettingsPage";

const femmeJsonMock = vi.fn();
const femmePutJsonMock = vi.fn();

vi.mock("../api/femmeClient", () => ({
  femmeJson: (...args: unknown[]) => femmeJsonMock(...args),
  femmePutJson: (...args: unknown[]) => femmePutJsonMock(...args),
}));

let meRole: "ADMIN" | "PROFESSIONAL" = "ADMIN";
let meImpersonation = false;
vi.mock("../hooks/useMe", () => ({
  useMe: () => ({
    me: {
      userId: 1,
      tenantId: 1,
      email: "isabelzymanscki@gmail.com",
      role: meRole,
      professionalId: null,
      impersonation: meImpersonation,
    },
    loading: false,
  }),
}));

let sifenInvoicingFlagEnabled = false;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) =>
    key === "SIFEN_ELECTRONIC_INVOICING" ? sifenInvoicingFlagEnabled : false,
}));

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <BusinessSettingsPage />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("BusinessSettingsPage", () => {
  beforeEach(() => {
    void i18n.changeLanguage("en");
    meRole = "ADMIN";
    meImpersonation = false;
    sifenInvoicingFlagEnabled = false;
    femmeJsonMock.mockReset();
    femmePutJsonMock.mockReset();
    femmeJsonMock.mockResolvedValue({
      businessName: "Demo",
      ruc: null,
      address: null,
      phone: null,
      contactEmail: null,
      logoDataUrl: null,
      rucValidForInvoicing: false,
      taxpayerType: null,
      economicActivityCode: null,
      economicActivityDescription: null,
      sifenFantasyName: null,
      kudeFooterMessage: null,
      sifenDepartmentCode: null,
      sifenDepartmentName: null,
      sifenCityCode: null,
      sifenCityName: null,
    });
    femmePutJsonMock.mockResolvedValue({});
  });

  afterEach(() => {
    cleanup();
  });

  it("loads business settings and shows the save action", async () => {
    renderPage();
    expect(await screen.findByRole("button", { name: /save/i })).toBeTruthy();
    expect(screen.getByLabelText(/business or legal name/i)).toBeTruthy();
  });

  it("shows a success alert at the top after saving", async () => {
    const user = userEvent.setup();
    renderPage();
    const name = await screen.findByLabelText(/business or legal name/i);
    // Save is only enabled once something changed.
    const save = screen.getByRole("button", { name: /save changes/i }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await user.type(name, " 2");
    expect(screen.getByTestId("business-unsaved").textContent).toMatch(/unsaved changes/i);
    await user.click(save);
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(
      screen.getByText(/Your business details were saved/i),
    ).toBeTruthy();
  });

  it("formats the phone field with the Paraguay mask while typing", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId("business-section-contact-toggle"));
    const phoneField = (await screen.findAllByLabelText(/^phone$/i))[0] as HTMLInputElement;
    await user.click(phoneField);
    await user.keyboard("0981123456");
    expect(phoneField.value).toBe("(0981) 123-456");
  });

  it("blocks save when the phone has fewer than 10 digits", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId("business-section-contact-toggle"));
    const phoneField = (await screen.findAllByLabelText(/^phone$/i))[0];
    await user.click(phoneField);
    await user.keyboard("0981123");
    const saveBtns = screen.getAllByRole("button", { name: /save changes/i });
    await user.click(saveBtns[0]);
    expect(await screen.findAllByText(/Enter the 10 digits/i)).toBeTruthy();
    expect(femmePutJsonMock).not.toHaveBeenCalled();
  });

  it("blocks save when the contact email is invalid", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId("business-section-contact-toggle"));
    const emailField = (await screen.findAllByLabelText(/contact email/i))[0];
    await user.click(emailField);
    await user.keyboard("@invalid.com");
    const saveBtns = screen.getAllByRole("button", { name: /save changes/i });
    await user.click(saveBtns[0]);
    expect(await screen.findAllByText(/Enter a valid email/i)).toBeTruthy();
    expect(femmePutJsonMock).not.toHaveBeenCalled();
  });

  it("shows a forbidden message and never loads data for a non-admin role", async () => {
    meRole = "PROFESSIONAL";
    renderPage();
    expect(
      await screen.findByText(/Only the business administrator can manage business settings/i),
    ).toBeTruthy();
    expect(femmeJsonMock).not.toHaveBeenCalledWith("/api/business-profile");
  });

  it("shows the tax data read-only for the salon's own admin, below the salon data", async () => {
    sifenInvoicingFlagEnabled = true;
    femmeJsonMock.mockResolvedValue({
      businessName: "Demo",
      ruc: "80000005-6",
      address: "Av. España 1234",
      phone: null,
      contactEmail: null,
      logoDataUrl: null,
      rucValidForInvoicing: true,
      taxpayerType: "LEGAL_ENTITY",
      economicActivityCode: "96021",
      economicActivityDescription: "Peluquería",
      sifenFantasyName: null,
      kudeFooterMessage: null,
      sifenDepartmentCode: "11",
      sifenDepartmentName: "Central",
      sifenCityCode: "101",
      sifenCityName: "San Lorenzo",
    });
    const user = userEvent.setup();
    renderPage();
    await screen.findByLabelText(/business or legal name/i);

    // Order of the folds: salon data, contact, logo, then tax data.
    const toggles = screen
      .getAllByTestId(/^business-section-.*-toggle$/)
      .map((el) => el.getAttribute("data-testid"));
    expect(toggles).toEqual([
      "business-section-general-toggle",
      "business-section-contact-toggle",
      "business-section-logo-toggle",
      "business-section-fiscal-toggle",
    ]);

    await user.click(screen.getByTestId("business-section-fiscal-toggle"));
    expect(screen.getByTestId("business-fiscal-locked")).toBeTruthy();
    expect(screen.getByTestId("business-fiscal-ruc").textContent).toContain("80000005-6");
    expect(screen.getByTestId("business-fiscal-taxpayer-type").textContent).toMatch(/legal entity/i);
    expect(screen.getByTestId("business-fiscal-economic-activity-code").textContent).toContain("96021");
    expect(screen.getByTestId("business-fiscal-locality").textContent).toContain("Central · San Lorenzo");
    // No inputs for the tax data: it can't be edited from here.
    expect(screen.queryByLabelText(/^RUC/)).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByLabelText(/economic activity code/i)).toBeNull();
  });

  it("saves the salon data and sends the tax data back exactly as it was", async () => {
    femmeJsonMock.mockResolvedValue({
      businessName: "Demo",
      ruc: "80000005-6",
      address: null,
      phone: null,
      contactEmail: null,
      logoDataUrl: null,
      rucValidForInvoicing: true,
      taxpayerType: "INDIVIDUAL",
      economicActivityCode: "96021",
      economicActivityDescription: "Peluquería",
      sifenFantasyName: null,
      kudeFooterMessage: null,
      sifenDepartmentCode: "11",
      sifenDepartmentName: "Central",
      sifenCityCode: "101",
      sifenCityName: "San Lorenzo",
    });
    const user = userEvent.setup();
    renderPage();
    const name = await screen.findByLabelText(/business or legal name/i);
    await user.type(name, " 2");
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(femmePutJsonMock).toHaveBeenCalledWith(
      "/api/business-profile",
      expect.objectContaining({
        businessName: "Demo 2",
        ruc: "80000005-6",
        taxpayerType: "INDIVIDUAL",
        economicActivityCode: "96021",
        sifenDepartmentCode: "11",
        sifenCityCode: "101",
      }),
    );
  });

  it("without the SIFEN flag the read-only tax data is just the RUC", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByLabelText(/business or legal name/i);
    await user.click(screen.getByTestId("business-section-fiscal-toggle"));
    expect(screen.getByTestId("business-fiscal-ruc").textContent).toMatch(/not set/i);
    expect(screen.queryByTestId("business-fiscal-taxpayer-type")).toBeNull();
    expect(screen.queryByTestId("business-fiscal-locality")).toBeNull();
  });

  it("shows the trade name field right below the business name, even with the SIFEN flag off", async () => {
    const user = userEvent.setup();
    renderPage();
    const businessName = await screen.findByLabelText(/business or legal name/i);
    const tradeName = screen.getByLabelText(/trade name/i);
    expect(tradeName).toBeTruthy();
    // trade name comes after the business name in DOM order
    expect(
      businessName.compareDocumentPosition(tradeName) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.type(tradeName, "Salón Demo");
    const saveBtns = screen.getAllByRole("button", { name: /save changes/i });
    await user.click(saveBtns[0]);
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(femmePutJsonMock).toHaveBeenCalledWith(
      "/api/business-profile",
      expect.objectContaining({ sifenFantasyName: "Salón Demo" }),
    );
  });

  it("lets a Platform Admin working inside the salon (impersonation) edit and save the tax data", async () => {
    meImpersonation = true;
    sifenInvoicingFlagEnabled = true;
    const user = userEvent.setup();
    renderPage();
    await screen.findByLabelText(/business or legal name/i);

    await user.click(screen.getByTestId("business-section-fiscal-toggle"));
    expect(screen.queryByTestId("business-fiscal-locked")).toBeNull();
    await user.type(screen.getByLabelText(/^RUC/), "80000005-6");
    await user.click(screen.getByRole("radio", { name: /legal entity/i }));
    await user.type(screen.getByLabelText(/economic activity code/i), "96020");
    await user.type(
      screen.getByLabelText(/economic activity description/i),
      "Peluquería y otros tratamientos de belleza",
    );

    const saveBtns = screen.getAllByRole("button", { name: /save changes/i });
    await user.click(saveBtns[0]);

    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(femmePutJsonMock).toHaveBeenCalledWith(
      "/api/business-profile",
      expect.objectContaining({
        ruc: "80000005-6",
        taxpayerType: "LEGAL_ENTITY",
        economicActivityCode: "96020",
        economicActivityDescription: "Peluquería y otros tratamientos de belleza",
        sifenDepartmentCode: null,
        sifenCityCode: null,
      }),
    );
  });

  it("an impersonating admin gets the RUC format error inline", async () => {
    meImpersonation = true;
    const user = userEvent.setup();
    renderPage();
    await screen.findByLabelText(/business or legal name/i);
    await user.click(screen.getByTestId("business-section-fiscal-toggle"));
    await user.type(screen.getByLabelText(/^RUC/), "123");
    await user.click(screen.getAllByRole("button", { name: /save changes/i })[0]);
    expect(femmePutJsonMock).not.toHaveBeenCalled();
    expect(document.getElementById("ruc-error")).toBeTruthy();
  });
});
