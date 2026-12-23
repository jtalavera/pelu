import { expect, test, type Page } from "@playwright/test";
import {
  applyChanges,
  assignToGroup,
  createCatalogItem,
  createGroup,
  createProfessional,
  enableCommissionsGlobally,
  loginAdminUi,
  provisionCommissionWorld,
  restoreCommissionsGlobal,
  type CommissionWorld,
} from "../../fixtures/commissions";

/**
 * HU-COM-40 · Catálogo: el % de comisión que paga cada servicio y producto
 * (requirements/user_stories/HU-COM-40-catalogo-porcentaje-aplicado.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-40");
});

async function openCatalog(page: Page, view: "services" | "products" = "services") {
  await loginAdminUi(page, w);
  await page.getByRole("link", { name: "Catalog" }).click();
  if (view === "products") await page.getByTestId("catalog-view-products").click();
}

/** Alisado (group 40 %) with two services, one of them with its own 30 %; plus a free service and a product. */
async function salon(request: Parameters<typeof createCatalogItem>[0]) {
  const token = w.adminToken;
  const alisado = await createGroup(request, token, "Alisado");
  const mediano = await createCatalogItem(request, token, w, "Alisado pelo mediano");
  const largo = await createCatalogItem(request, token, w, "Alisado pelo largo");
  const free = await createCatalogItem(request, token, w, "Baño de crema");
  const prod = await createCatalogItem(request, token, w, "Shampoo reparador", { kind: "PRODUCT" });
  await assignToGroup(request, token, alisado.id, [mediano.id, largo.id]);
  await applyChanges(request, token, [
    { scope: "DEFAULT_SERVICE", value: "10" },
    { scope: "DEFAULT_PRODUCT", value: "5" },
    { scope: "GROUP_RULE", groupId: alisado.id, value: "40" },
    { scope: "RULE", serviceId: largo.id, value: "30" },
  ]);
  return { mediano, largo, free, prod };
}

test("AC1 · cada servicio muestra el % que paga (propio, de su grupo o general) y ya no dice «Sin % de comisión»", async ({ page, request }) => {
  const s = await salon(request);
  await openCatalog(page);

  await expect(page.getByTestId(`svc-commission-${s.free.id}`)).toHaveText("10 %");
  await expect(page.getByTestId(`svc-commission-${s.mediano.id}`)).toHaveText("40 %");
  await expect(page.getByTestId(`svc-commission-${s.largo.id}`)).toHaveText("30 %");
  await expect(page.getByText("No commission %")).toHaveCount(0);
  await expect(page.locator("[data-testid^='svc-no-commission-']")).toHaveCount(0);
});

test("AC1 · en Productos muestra el % general de productos o el propio", async ({ page, request }) => {
  const s = await salon(request);
  await openCatalog(page, "products");
  await expect(page.getByTestId(`svc-commission-${s.prod.id}`)).toHaveText("5 %");
  await expect(page.getByTestId(`svc-commission-${s.prod.id}`)).toHaveAttribute("data-source", "GENERAL");

  await applyChanges(request, w.adminToken, [{ scope: "RULE", serviceId: s.prod.id, value: "12.5" }]);
  await page.reload();
  await page.getByTestId("catalog-view-products").click();
  await expect(page.getByTestId(`svc-commission-${s.prod.id}`)).toHaveText("12,5 %");
  await expect(page.getByTestId(`svc-commission-${s.prod.id}`)).toHaveAttribute("data-source", "OWN");
});

test("AC2 · la pastilla dice de dónde viene el %: general, grupo o propio (también en title y aria-label)", async ({ page, request }) => {
  const s = await salon(request);
  await openCatalog(page);

  const general = page.getByTestId(`svc-commission-${s.free.id}`);
  await expect(general).toHaveAttribute("data-source", "GENERAL");
  await expect(general).toHaveAttribute("aria-label", "Commission 10 %, general");

  const group = page.getByTestId(`svc-commission-${s.mediano.id}`);
  await expect(group).toHaveAttribute("data-source", "GROUP");
  await expect(group).toHaveAttribute("aria-label", "Commission 40 %, from group Alisado");
  await expect(group).toHaveAttribute("title", "Commission: 40 % (from group Alisado)");

  const own = page.getByTestId(`svc-commission-${s.largo.id}`);
  await expect(own).toHaveAttribute("data-source", "OWN");
  await expect(own).toHaveAttribute("aria-label", "Commission 30 %, its own");
});

test("AC3 · «+N excepciones» solo aparece si algún profesional cobra distinto en ese ítem", async ({ page, request }) => {
  const s = await salon(request);
  const gaby = await createProfessional(request, w.adminToken, "Gaby");
  await applyChanges(request, w.adminToken, [
    { scope: "RULE", serviceId: s.largo.id, professionalId: gaby.id, value: "50" },
    { scope: "RULE", serviceId: s.largo.id, professionalId: w.ana.id, value: "45" },
  ]);
  await openCatalog(page);
  await expect(page.getByTestId(`svc-commission-exceptions-${s.largo.id}`)).toHaveText("+2 exceptions");
  await expect(page.getByTestId(`svc-commission-exceptions-${s.mediano.id}`)).toHaveCount(0);

  await applyChanges(request, w.adminToken, [{ scope: "RULE", serviceId: s.largo.id, professionalId: w.ana.id, value: null }]);
  await page.reload();
  await expect(page.getByTestId(`svc-commission-exceptions-${s.largo.id}`)).toHaveText("+1 exception");
});

test("AC4 · la leyenda explica los tres colores según la solapa (servicios / productos)", async ({ page, request }) => {
  await salon(request);
  await openCatalog(page);
  const legend = page.getByTestId("catalog-commission-legend");
  await expect(legend).toBeVisible();
  await expect(legend).toContainText("How to read the commission %");
  await expect(legend).toContainText("the general % of services");
  await expect(legend).toContainText("its group's %");
  await expect(legend).toContainText("a % of the item's own");

  await page.getByTestId("catalog-view-products").click();
  await expect(page.getByTestId("catalog-commission-legend")).toContainText("the general % of products");
});

test("AC5 · al guardar un % desde la solapa «Comisión» y cerrar, la fila muestra el % nuevo y su origen", async ({ page, request }) => {
  const s = await salon(request);
  await openCatalog(page);
  await expect(page.getByTestId(`svc-commission-${s.free.id}`)).toHaveAttribute("data-source", "GENERAL");

  await page.getByTestId(`svc-row-${s.free.id}`).click();
  await page.getByTestId("svc-tab-commission").click();
  await page.locator(`#commission-general-${s.free.id}`).fill("22");
  await page.getByTestId("commission-save-general").click();
  await page.getByTestId("commission-apply-mode-IMMEDIATE").check();
  await page.getByTestId("commission-apply-confirm").click();
  await expect(page.getByTestId("commission-apply-dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await expect(page.getByTestId(`svc-commission-${s.free.id}`)).toHaveText("22 %");
  await expect(page.getByTestId(`svc-commission-${s.free.id}`)).toHaveAttribute("data-source", "OWN");
});

test("AC6 · con comisiones apagadas para el salón no hay pastilla ni leyenda", async ({ page, request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-40 off", { commissionsEnabled: false });
  const item = await createCatalogItem(request, w.adminToken, w, "Corte simple");
  await openCatalog(page);
  await expect(page.getByTestId(`svc-row-${item.id}`)).toBeVisible();
  await expect(page.locator("[data-testid^='svc-commission-']")).toHaveCount(0);
  await expect(page.getByTestId("catalog-commission-legend")).toHaveCount(0);
});

test("AC7 · en el celular la pastilla y las excepciones quedan junto al nombre sin desbordar la fila", async ({ page, request }) => {
  const s = await salon(request);
  const gaby = await createProfessional(request, w.adminToken, "Gaby");
  await applyChanges(request, w.adminToken, [{ scope: "RULE", serviceId: s.largo.id, professionalId: gaby.id, value: "50" }]);
  await openCatalog(page);
  await page.setViewportSize({ width: 390, height: 844 });

  const row = page.getByTestId(`svc-row-${s.largo.id}`);
  const pill = page.getByTestId(`svc-commission-${s.largo.id}`);
  await expect(pill).toBeVisible();
  await expect(page.getByTestId(`svc-commission-exceptions-${s.largo.id}`)).toBeVisible();
  const rowBox = (await row.boundingBox())!;
  const pillBox = (await pill.boundingBox())!;
  expect(pillBox.x + pillBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
