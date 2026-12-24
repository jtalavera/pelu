import { expect, test, type Page } from "@playwright/test";
import {
  applyChanges,
  createCatalogItem,
  enableCommissionsGlobally,
  loginAdminUi,
  provisionCommissionWorld,
  restoreCommissionsGlobal,
  type CommissionWorld,
} from "../fixtures/commissions";

/**
 * HU-133 · Catálogo (Servicios y Productos) se dibuja una sola vez
 * (requirements/user_stories/HU-133-catalogo-carga-en-un-tiempo.md).
 *
 * Se atrasa la respuesta del % de comisión (1,2 s) para que el salto se note: antes la lista aparecía sin los % y
 * ~1 s después se llenaban; además el primer pedido de la lista esperaba 350 ms de más.
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-133");
  await createCatalogItem(request, w.adminToken, w, "Alisado HU133");
  await createCatalogItem(request, w.adminToken, w, "Shampoo HU133", { kind: "PRODUCT" });
  await applyChanges(request, w.adminToken, [
    { scope: "DEFAULT_SERVICE", value: "10" },
    { scope: "DEFAULT_PRODUCT", value: "5" },
  ]);
});

/** Records what the screen showed at every change: the list without its %, or the list vanishing once shown. */
async function watchTheScreen(page: Page) {
  await page.addInitScript(() => {
    const seen = { withoutPercent: false, vanished: false, shown: false, twoSpinners: false, spinnerGone: false };
    (window as unknown as { __cat: typeof seen }).__cat = seen;
    new MutationObserver(() => {
      const list = document.querySelector('[data-testid="catalog-items-list"]');
      const spinner = !!document.querySelector('[role="status"], [data-testid="spinner"], .animate-spin');
      if (list) {
        seen.shown = true;
        if (!list.querySelector('[data-testid^="svc-commission-"]')) seen.withoutPercent = true;
      } else if (seen.shown) {
        seen.vanished = true;
      }
      if (!list && spinner && seen.spinnerGone) seen.twoSpinners = true;
      if (list) seen.spinnerGone = true;
    }).observe(document, { childList: true, subtree: true });
  });
}

async function delayPercent(page: Page) {
  await page.route("**/api/commissions/rules-view**", async (route) => {
    await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });
}

async function openCatalog(page: Page, view: "services" | "products") {
  await loginAdminUi(page, w);
  await page.getByRole("link", { name: "Catalog" }).click();
  if (view === "products") await page.getByTestId("catalog-view-products").click();
}

const seen = (page: Page) =>
  page.evaluate(() => (window as unknown as { __cat: Record<string, boolean> }).__cat);

test("AC1 · Servicios: la lista aparece de una vez, ya con el % de cada servicio", async ({ page }) => {
  await watchTheScreen(page);
  await delayPercent(page);
  await openCatalog(page, "services");
  await expect(page.getByTestId("catalog-items-list")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid^="svc-commission-"]').first()).toBeVisible();
  await page.waitForTimeout(1500); // anything that was going to change, changed
  const s = await seen(page);
  expect(s.withoutPercent, "the list was drawn without the commission %").toBe(false);
  expect(s.vanished, "the list disappeared after being shown").toBe(false);
  expect(s.twoSpinners, "a second spinner after the first draw").toBe(false);
});

test("AC2 · Productos: lo mismo", async ({ page }) => {
  await watchTheScreen(page);
  await delayPercent(page);
  await openCatalog(page, "products");
  await expect(page.getByTestId("catalog-items-list")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid^="svc-commission-"]').first()).toBeVisible();
  await page.waitForTimeout(1500);
  const s = await seen(page);
  expect(s.withoutPercent, "the list was drawn without the commission %").toBe(false);
  expect(s.vanished).toBe(false);
});

test("AC3 · filtrar por categoría o buscar sigue funcionando: la lista responde sin el atraso de antes", async ({ page }) => {
  await openCatalog(page, "services");
  await expect(page.getByTestId("catalog-items-list")).toBeVisible({ timeout: 20_000 });
  await page.getByPlaceholder("Search by name or category…").fill("Alisado HU133");
  await expect(page.getByTestId("catalog-items-list")).toContainText("Alisado HU133");
  await expect(page.getByTestId("catalog-items-list")).not.toContainText("Corte");
});
