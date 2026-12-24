import { expect, test, type Page } from "@playwright/test";
import {
  createCatalogItem,
  loginAdminUi,
  provisionCommissionWorld,
  setGlobalFlag,
  setTenantFlag,
  type CommissionWorld,
} from "../fixtures/commissions";

/**
 * HU-136 · Catálogo › Servicios: el banner «Registro técnico por categoría» y la lista salen juntos
 * (requirements/user_stories/HU-136-catalogo-banner-y-lista-en-un-tiempo.md).
 *
 * Se atrasa la respuesta de las plantillas (1,2 s): antes la lista aparecía y el banner entraba después, empujándola.
 */
test.describe.configure({ mode: "serial" });

const FLAG = "TECHNICAL_RECORD";
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  await setGlobalFlag(request, FLAG, true);
  w = await provisionCommissionWorld(request, "HU-136");
  await setTenantFlag(request, w.tenantId, FLAG, true);
  await createCatalogItem(request, w.adminToken, w, "Alisado HU136");
});

test.afterEach(async ({ request }) => {
  await setGlobalFlag(request, FLAG, false);
});

/** Records, at every change, whether the list was on screen without the strip, or whether the list moved down. */
async function watchTheScreen(page: Page) {
  await page.addInitScript(() => {
    const seen = { listWithoutStrip: false, stripWithoutList: false, moved: false, firstTop: -1 };
    (window as unknown as { __cat: typeof seen }).__cat = seen;
    new MutationObserver(() => {
      const list = document.querySelector('[data-testid="catalog-items-list"]');
      const strip = document.querySelector('[data-testid="technical-templates"]');
      if (list && !strip) seen.listWithoutStrip = true;
      if (strip && !list) seen.stripWithoutList = true;
      if (list) {
        const top = Math.round(list.getBoundingClientRect().top + window.scrollY);
        if (seen.firstTop < 0) seen.firstTop = top;
        else if (Math.abs(top - seen.firstTop) > 1) seen.moved = true;
      }
    }).observe(document, { childList: true, subtree: true, attributes: true });
  });
}

async function delayTemplates(page: Page) {
  await page.route("**/api/settings/technical-templates", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });
}

const seen = (page: Page) =>
  page.evaluate(() => (window as unknown as { __cat: Record<string, boolean | number> }).__cat);

async function openServices(page: Page) {
  await loginAdminUi(page, w);
  await page.getByRole("link", { name: "Catalog" }).click();
}

test("AC1 · el banner y la lista aparecen juntos, y la lista no se mueve después", async ({ page }) => {
  await watchTheScreen(page);
  await delayTemplates(page);
  await openServices(page);
  await expect(page.getByTestId("catalog-items-list")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("technical-templates")).toBeVisible();
  await page.waitForTimeout(1500);
  const s = await seen(page);
  expect(s.listWithoutStrip, "the list was drawn before the strip").toBe(false);
  expect(s.stripWithoutList, "the strip was drawn before the list").toBe(false);
  expect(s.moved, "the list moved after being drawn").toBe(false);
});

test("AC2 · si las plantillas no se pueden leer, la lista sale igual (sin banner) y sin errores", async ({ page }) => {
  await page.route("**/api/settings/technical-templates", (route) =>
    route.request().method() === "GET" ? route.fulfill({ status: 403, json: { message: "FORBIDDEN" } }) : route.continue(),
  );
  await openServices(page);
  await expect(page.getByTestId("catalog-items-list")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("technical-templates")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("AC3 · con la función apagada no se piden las plantillas y la lista no espera", async ({ page, request }) => {
  await setTenantFlag(request, w.tenantId, FLAG, false);
  let asked = 0;
  await page.route("**/api/settings/technical-templates", (route) => {
    asked += 1;
    return route.continue();
  });
  await openServices(page);
  await expect(page.getByTestId("catalog-items-list")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("technical-templates")).toHaveCount(0);
  expect(asked).toBe(0);
});

test("AC4 · «Asignar plantillas» sigue funcionando: abre la ventana y guarda un cambio", async ({ page }) => {
  await openServices(page);
  await expect(page.getByTestId("technical-templates")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("technical-templates-open").click();
  await expect(page.getByTestId("technical-templates-dialog")).toBeVisible();
  await page.getByTestId("technical-warn-switch").dispatchEvent("click"); // «Guardar» solo se habilita con un cambio
  await page.getByTestId("technical-templates-save").click();
  await expect(page.getByTestId("technical-templates-dialog")).toHaveCount(0);
  await expect(page.getByTestId("technical-templates-saved")).toBeVisible();
});
