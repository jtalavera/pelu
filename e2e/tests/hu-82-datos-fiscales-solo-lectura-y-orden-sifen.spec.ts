import { expect, test } from "@playwright/test";
import {
  API_BASE,
  apiGetJson,
  authHeaders,
  impersonateTenantApi,
  loginAsDemoApi,
  putBusinessProfileApi,
  setTenantFeatureFlag,
} from "../fixtures/api";
import { loginAsDemo, loginAsDemoImpersonation } from "../fixtures/auth";
import { openBusinessSection, setControlledInputValue } from "../fixtures/ui";

// HU-82 · Datos fiscales del negocio solo para la plataforma + «Numeración inutilizada» primero.
// Story: requirements/user_stories/HU-82-datos-fiscales-solo-lectura-y-orden-sifen.md

const DEMO_TENANT_ID = 1;
const SIFEN_FLAG = "SIFEN_ELECTRONIC_INVOICING";
const RUC = "80000005-6";

type Profile = {
  businessName: string;
  ruc: string | null;
  address: string | null;
  phone: string | null;
  contactEmail: string | null;
  taxpayerType: string | null;
  economicActivityCode: string | null;
  economicActivityDescription: string | null;
  sifenDepartmentCode: string | null;
  sifenDepartmentName: string | null;
  sifenCityCode: string | null;
  sifenCityName: string | null;
  sifenFantasyName: string | null;
  kudeFooterMessage: string | null;
};

const baseProfile = (over: Partial<Profile> = {}) => ({
  businessName: "Peluqueria E2E HU82",
  ruc: RUC,
  address: "Avda. Mcal. Lopez 1234",
  phone: "0981123456",
  contactEmail: "contacto@e2e-hu82.test",
  logoDataUrl: null,
  taxpayerType: "INDIVIDUAL",
  economicActivityCode: "96020",
  economicActivityDescription: "Peluqueria y otros tratamientos de belleza",
  sifenDepartmentCode: "12",
  sifenDepartmentName: "CENTRAL",
  sifenCityCode: "5044",
  sifenCityName: "FERNANDO DE LA MORA",
  sifenFantasyName: null,
  kudeFooterMessage: null,
  ...over,
});

test.describe("HU-82 · Datos fiscales de solo lectura y orden de SIFEN", () => {
  test.beforeEach(async ({ request }) => {
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, SIFEN_FLAG, true);
    await putBusinessProfileApi(request, baseProfile());
  });
  test.afterEach(async ({ request }) => {
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, SIFEN_FLAG, false);
  });

  test("AC1 · el administrador del salón ve los datos fiscales bloqueados, sin campos editables", async ({
    page,
  }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/business");
    await openBusinessSection(page, "fiscal");

    await expect(page.getByTestId("business-fiscal-locked")).toContainText("Flowbit manages your tax data");
    await expect(page.getByTestId("business-fiscal-ruc")).toContainText(RUC);
    await expect(page.getByTestId("business-fiscal-economic-activity-code")).toContainText("96020");
    await expect(page.getByTestId("business-fiscal-locality")).toContainText("FERNANDO DE LA MORA");
    await expect(page.getByLabel("RUC", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Economic activity code")).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "Legal entity" })).toHaveCount(0);
  });

  test("AC1 · sin el flag de SIFEN solo se muestra el RUC", async ({ page, request }) => {
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, SIFEN_FLAG, false);
    await loginAsDemo(page);
    await page.goto("/app/settings/business");
    await openBusinessSection(page, "fiscal");
    await expect(page.getByTestId("business-fiscal-ruc")).toContainText(RUC);
    await expect(page.getByTestId("business-fiscal-economic-activity-code")).toHaveCount(0);
  });

  test("AC2 · en Negocio los datos del salón van primero y los fiscales al final", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/business");
    const toggles = page.locator('[data-testid^="business-section-"][data-testid$="-toggle"]');
    await expect(toggles).toHaveCount(4);
    const ids = await toggles.evaluateAll((els) =>
      els.map((el) => (el.getAttribute("data-testid") ?? "").replace("business-section-", "").replace("-toggle", "")),
    );
    expect(ids).toEqual(["general", "contact", "logo", "fiscal"]);
  });

  test("AC3 · lo que no es fiscal sigue editable y los datos fiscales no cambian al guardar", async ({
    page,
    request,
  }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/business");
    const unique = `Salon HU82 ${Date.now()}`;
    await page.getByLabel("Business or legal name").fill(unique);
    await openBusinessSection(page, "contact");
    await setControlledInputValue(page.getByLabel("Phone"), "0981123456");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Your business details were saved.")).toBeVisible();

    const token = await loginAsDemoApi(request);
    const saved = await apiGetJson<Profile>(request, token, "/api/business-profile");
    expect(saved.businessName).toBe(unique);
    expect(saved.ruc).toBe(RUC);
    expect(saved.economicActivityCode).toBe("96020");
    expect(saved.sifenCityName).toBe("FERNANDO DE LA MORA");
  });

  test("AC4 · el servidor rechaza con 403 BUSINESS_FISCAL_DATA_LOCKED cualquier cambio fiscal del salón y no guarda nada", async ({
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const current = await apiGetJson<Profile>(request, token, "/api/business-profile");
    const base = { ...baseProfile(), businessName: current.businessName, logoDataUrl: null };
    const variants: Array<Record<string, unknown>> = [
      { ruc: "80000010-1" },
      { taxpayerType: "LEGAL_ENTITY" },
      { economicActivityCode: "11111" },
      { economicActivityDescription: "Otra actividad" },
      { sifenDepartmentCode: "11", sifenDepartmentName: "ALTO PARANA" },
      { sifenCityCode: "1", sifenCityName: "OTRA CIUDAD" },
    ];
    for (const over of variants) {
      const res = await request.put(`${API_BASE}/api/business-profile`, {
        headers: authHeaders(token),
        data: { ...base, businessName: "No debe guardarse", ...over },
      });
      expect(res.status(), JSON.stringify(over)).toBe(403);
      expect(((await res.json()) as { error?: string; message?: string }).error ?? "").toBe(
        "BUSINESS_FISCAL_DATA_LOCKED",
      );
    }
    const after = await apiGetJson<Profile>(request, token, "/api/business-profile");
    expect(after.businessName).toBe(current.businessName);
    expect(after.ruc).toBe(RUC);
    expect(after.economicActivityCode).toBe("96020");

    // Same fiscal data, other field changed: saved.
    const ok = await request.put(`${API_BASE}/api/business-profile`, {
      headers: authHeaders(token),
      data: { ...base, address: "Otra direccion 99" },
    });
    expect(ok.status(), await ok.text()).toBe(200);
  });

  test("AC5 · la plataforma, dentro del salón, edita y guarda los datos fiscales (con validación del RUC)", async ({
    page,
    request,
  }) => {
    await loginAsDemoImpersonation(page, request);
    await page.goto("/app/settings/business");
    await openBusinessSection(page, "fiscal");

    await expect(page.getByTestId("business-fiscal-locked")).toHaveCount(0);
    await page.getByLabel("RUC", { exact: true }).fill("bad-ruc");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator("#ruc-error")).toContainText(/80000005-6/);

    await page.getByLabel("RUC", { exact: true }).fill(RUC);
    await page.getByLabel("Economic activity code").fill("96021");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Your business details were saved.")).toBeVisible();

    const token = await impersonateTenantApi(request, DEMO_TENANT_ID);
    const saved = await apiGetJson<Profile>(request, token, "/api/business-profile");
    expect(saved.economicActivityCode).toBe("96021");
  });

  test("AC6 · SIFEN: «Numeración inutilizada» primero y abierta; Certificado y CSC cerradas", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/sifen");
    const folds = page.locator('[data-testid^="sifen-fold-"]:not([data-testid$="-count"])');
    await expect(folds).toHaveCount(3);
    const ids = await folds.evaluateAll((els) =>
      els.map((el) => (el.getAttribute("data-testid") ?? "").replace("sifen-fold-", "")),
    );
    expect(ids).toEqual(["numberVoiding", "certificate", "csc"]);
    await expect(page.getByTestId("sifen-fold-numberVoiding")).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("sifen-fold-certificate")).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("sifen-fold-csc")).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("sifen-number-voiding-section")).toBeVisible();
  });
});
