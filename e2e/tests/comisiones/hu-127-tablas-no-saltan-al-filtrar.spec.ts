import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  applyChanges,
  enableCommissionsGlobally,
  entriesOfInvoice,
  generateSettlements,
  issueInvoice,
  liquidarRow,
  liquidarTab,
  loginAdminUi,
  openCommissions,
  provisionCommissionWorld,
  restoreCommissionsGlobal,
  type CommissionWorld,
} from "../../fixtures/commissions";
import { loginAsDemo } from "../../fixtures/auth";
import { loginAsDemoApi, seedClient } from "../../fixtures/api";

/**
 * HU-127 · Las tablas no saltan al filtrar: el control que se tocó se queda donde está
 * (requirements/user_stories/HU-127-tablas-no-saltan-al-filtrar.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-127");
  await applyChanges(request, w.adminToken, [{ scope: "DEFAULT_SERVICE", value: "40" }]);
  // 12 sales, none paid, none voided: «Todas» fills a page, «Pagadas» is empty.
  for (let i = 0; i < 12; i++) {
    const inv = await issueInvoice(request, w.adminToken, [{ serviceId: w.service.id, name: w.service.name, professionalId: w.ana.id }]);
    await entriesOfInvoice(request, w.adminToken, inv.id, 1);
  }
});

async function openMovements(page: Page) {
  await page.setViewportSize({ width: 1280, height: 640 });
  await loginAdminUi(page, w);
  await openCommissions(page, "activity");
  await page.getByTestId("activity-tab-movements").click();
  await expect(page.getByTestId("movement-row")).toHaveCount(10);
}

/**
 * Scrolls the page until `el` sits in the middle of the window (as when the person read the list and goes for the
 * filter). Not at the very top: the fixed top bar would cover it and Playwright would scroll again before clicking.
 */
async function scrollToMiddle(el: Locator) {
  await el.evaluate((node) => node.scrollIntoView({ block: "center" }));
  await expect.poll(async () => Math.round((await el.boundingBox())!.y)).toBeGreaterThan(150);
}

const topOf = async (el: Locator) => (await el.boundingBox())!.y;

test("AC1 · al pasar de «Todas» a «Pagadas» (casi sin filas) los chips quedan donde estaban", async ({ page }) => {
  await openMovements(page);
  const paid = page.getByTestId("movements-pay-paid");
  await scrollToMiddle(paid);
  const before = await topOf(paid);

  await paid.click();
  await expect(page.getByTestId("movement-row")).toHaveCount(0);
  await expect(page.getByTestId("movements-pay-paid")).toHaveAttribute("aria-pressed", "true");
  expect(Math.abs((await topOf(paid)) - before), "the chip moved on the screen").toBeLessThanOrEqual(2);
});

test("AC2 · volver a «Todas» también deja los chips quietos, y se puede repetir sin acumular saltos", async ({ page }) => {
  await openMovements(page);
  const paid = page.getByTestId("movements-pay-paid");
  const all = page.getByTestId("movements-pay-all");
  await scrollToMiddle(paid);
  const before = await topOf(paid);
  for (let i = 0; i < 2; i++) {
    await paid.click();
    await expect(page.getByTestId("movement-row")).toHaveCount(0);
    expect(Math.abs((await topOf(paid)) - before)).toBeLessThanOrEqual(2);
    await all.click();
    await expect(page.getByTestId("movement-row")).toHaveCount(10);
    expect(Math.abs((await topOf(paid)) - before)).toBeLessThanOrEqual(2);
  }
});

test("AC3 · el paginador: «Siguiente» (2 filas en la última página) deja el botón donde estaba", async ({ page }) => {
  await openMovements(page);
  const next = page.getByRole("button", { name: "Next" });
  await next.evaluate((node) => node.scrollIntoView({ block: "center" }));
  const before = await topOf(next);

  await next.click();
  await expect(page.getByTestId("movement-row")).toHaveCount(2);
  expect(Math.abs((await topOf(next)) - before), "the pager moved on the screen").toBeLessThanOrEqual(2);
});

test("AC4 · «Filas por página» (10 → 25) deja el selector quieto", async ({ page }) => {
  await openMovements(page);
  const size = page.getByLabel("Rows per page:");
  await size.evaluate((node) => node.scrollIntoView({ block: "center" }));
  const before = await topOf(size);
  await size.focus();
  await page.keyboard.press("ArrowDown"); // 10 → 25, as a person would do it (selectOption fires no key or pointer event)
  await expect(page.getByTestId("movement-row")).toHaveCount(12);
  expect(Math.abs((await topOf(size)) - before)).toBeLessThanOrEqual(2);
});

test("AC5 · en el celular también: el chip se queda donde estaba y no hay desborde", async ({ page }) => {
  await openMovements(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const paid = page.getByTestId("movements-pay-paid");
  await scrollToMiddle(paid);
  const before = await topOf(paid);
  await paid.click();
  await expect(page.getByTestId("movement-row")).toHaveCount(0);
  expect(Math.abs((await topOf(paid)) - before)).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("AC6 · en Clientes también: al filtrar a «Activos» el chip se queda donde estaba", async ({ page, request }) => {
  const token = await loginAsDemoApi(request);
  const stamp = Date.now();
  for (let i = 0; i < 12; i++) await seedClient(request, token, `Scroll Cliente ${stamp} ${i}`);
  await page.setViewportSize({ width: 1280, height: 640 });
  await loginAsDemo(page);
  await page.goto("/app/clients");
  await expect(page.getByTestId("clients-list")).toBeVisible();

  const active = page.getByTestId("clients-filter-active");
  await scrollToMiddle(active);
  const before = await topOf(active);
  await active.click();
  await expect(active).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(600); // the list answers from the server
  expect(Math.abs((await topOf(active)) - before), "the filter chip moved on the screen").toBeLessThanOrEqual(2);
  await page.getByTestId("clients-filter-all").click();
  await page.waitForTimeout(600);
  expect(Math.abs((await topOf(active)) - before)).toBeLessThanOrEqual(2);
});

test("AC7 · en el detalle de una liquidación (pantalla completa) el chip de tipo se queda donde estaba", async ({ page, request }) => {
  await applyChanges(request, w.adminToken, [{ scope: "DEFAULT_PRODUCT", value: "10" }]);
  const sale = await issueInvoice(request, w.adminToken, [{ serviceId: w.product.id, name: w.product.name, professionalId: w.ana.id }]);
  await entriesOfInvoice(request, w.adminToken, sale.id, 1);
  await generateSettlements(request, w.adminToken, [w.ana.id]); // 12 service lines + 1 product line

  await page.setViewportSize({ width: 1280, height: 640 });
  await loginAdminUi(page, w);
  await openCommissions(page, "settle");
  await liquidarTab(page, "DRAFT");
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();
  await page.getByRole("dialog").first().getByTestId("settlement-panel-fullpage").click();
  const detail = page.getByTestId("commission-settlement-detail");
  await expect(detail.getByTestId("settlement-line")).toHaveCount(10);

  const product = detail.getByTestId("settlement-kind-PRODUCT");
  await scrollToMiddle(product);
  const before = await topOf(product);
  await product.click();
  await expect(detail.getByTestId("settlement-line")).toHaveCount(1);
  expect(Math.abs((await topOf(product)) - before), "the type chip moved on the screen").toBeLessThanOrEqual(2);
  await detail.getByTestId("settlement-kind-all").click();
  await expect(detail.getByTestId("settlement-line")).toHaveCount(10);
  expect(Math.abs((await topOf(product)) - before)).toBeLessThanOrEqual(2);
});
