import { expect, test, type Locator, type Page } from "@playwright/test";
import { apiPostJson } from "../../fixtures/api";
import {
  applyChanges,
  approveSettlementApi,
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
  todayYmd,
  voidInvoice,
  type CommissionWorld,
} from "../../fixtures/commissions";

/**
 * HU-COM-43 · Detalle de liquidación: tabla paginada, con buscador y sin las ventas anuladas de una liquidación pagada
 * (requirements/user_stories/HU-COM-43-liquidacion-tabla-paginada.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-43");
  await applyChanges(request, w.adminToken, [
    { scope: "BASE", value: "NET_OF_TAX" },
    { scope: "DEFAULT_SERVICE", value: "40" },
    { scope: "DEFAULT_PRODUCT", value: "10" },
  ]);
});

type Req = Parameters<typeof issueInvoice>[0];

/** One invoice with a service + a product, and another with 11 services: 13 lines of Ana. */
async function thirteenLines(request: Req) {
  const first = await issueInvoice(request, w.adminToken, [
    { serviceId: w.service.id, name: w.service.name, price: 100000, professionalId: w.ana.id },
    { serviceId: w.product.id, name: w.product.name, price: 100000, professionalId: w.ana.id },
  ]);
  await entriesOfInvoice(request, w.adminToken, first.id, 2);
  const many = await issueInvoice(
    request,
    w.adminToken,
    Array.from({ length: 11 }, () => ({ serviceId: w.service.id, name: w.service.name, price: 50000, professionalId: w.ana.id })),
  );
  await entriesOfInvoice(request, w.adminToken, many.id, 11);
  const [draft] = await generateSettlements(request, w.adminToken, [w.ana.id]);
  return { draft, first, many };
}

async function openPopup(page: Page, status: "DRAFT" | "PAID" = "DRAFT") {
  await loginAdminUi(page, w);
  await openCommissions(page, "settle");
  await liquidarTab(page, status);
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();
  const dialog = page.getByRole("dialog").first();
  await expect(dialog.getByTestId("settlement-panel")).toBeVisible();
  const detail = dialog.getByTestId("commission-settlement-detail");
  await expect(detail.getByTestId("settlement-table")).toBeVisible();
  return detail;
}

async function openFullPage(page: Page) {
  const dialog = page.getByRole("dialog").first();
  await dialog.getByTestId("settlement-panel-fullpage").click();
  const detail = page.getByTestId("commission-settlement-detail");
  await expect(page.getByTestId("settlement-back")).toBeVisible();
  await expect(detail.getByTestId("settlement-table")).toBeVisible();
  return detail;
}

const names = (scope: Locator) => scope.getByTestId("settlement-line").locator("span.font-semibold");

test("AC1 · AC2 · una tabla plana con la fecha en cada fila, 10 líneas por página y el total de TODAS las páginas, igual en la ventana y en pantalla completa", async ({
  page,
  request,
}) => {
  await thirteenLines(request);
  const popup = await openPopup(page);

  const check = async (scope: Locator) => {
    await expect(scope.getByTestId("settlement-day")).toHaveCount(0);
    await expect(scope.getByTestId("settlement-head")).toContainText("Date");
    await expect(scope.getByTestId("settlement-line")).toHaveCount(10);
    await expect(scope.getByTestId("settlement-line-date").first()).toHaveText(/\d/);
    await expect(scope.getByTestId("settlement-pager")).toContainText("1–10 of 13");
    // 40 % of 100.000/1.1 … the total and the count are those of the 13 lines, not of the page on screen.
    await expect(scope.getByTestId("settlement-lines-count")).toContainText("13 lines");
    await scope.getByRole("button", { name: "Next" }).click();
    await expect(scope.getByTestId("settlement-line")).toHaveCount(3);
    await expect(scope.getByTestId("settlement-pager")).toContainText("11–13 of 13");
    await expect(scope.getByTestId("settlement-lines-count")).toContainText("13 lines");
    await scope.getByRole("button", { name: "Previous" }).click();
    await expect(scope.getByTestId("settlement-line")).toHaveCount(10);
    await scope.getByLabel("Rows per page:").selectOption("25");
    await expect(scope.getByTestId("settlement-line")).toHaveCount(13);
    await expect(scope.getByTestId("settlement-pager")).toContainText("1–13 of 13");
    await scope.getByLabel("Rows per page:").selectOption("10");
  };
  const total = await popup.getByTestId("settlement-lines-total").innerText();
  await check(popup);
  const full = await openFullPage(page);
  await check(full);
  await expect(full.getByTestId("settlement-lines-total")).toHaveText(total);
});

test("AC1 · tocar FECHA invierte el orden (más antigua primero por defecto)", async ({ page, request }) => {
  await thirteenLines(request);
  const popup = await openPopup(page);
  const sort = popup.getByTestId("settlement-sort");
  await expect(sort).toHaveAttribute("data-order", "asc");
  await popup.getByLabel("Rows per page:").selectOption("25");
  const asc = await names(popup).allInnerTexts();
  await sort.click();
  await expect(sort).toHaveAttribute("data-order", "desc");
  const desc = await names(popup).allInnerTexts();
  expect(desc).toHaveLength(asc.length);
  expect(new Set(desc)).toEqual(new Set(asc));
});

test("AC3 · el buscador filtra por ítem o comprobante (también con Enter), vuelve a la página 1 y avisa si no hay coincidencias", async ({
  page,
  request,
}) => {
  const { first } = await thirteenLines(request);
  const popup = await openPopup(page);
  await popup.getByTestId("settlement-query").fill(w.product.name);
  await popup.getByTestId("settlement-query").press("Enter");
  await expect(popup.getByTestId("settlement-line")).toHaveCount(1);
  await expect(popup.getByTestId("settlement-pager")).toContainText("1–1 of 1");

  // By invoice number: the first invoice has the service and the product.
  const invoiceNumber = (await popup.getByTestId("settlement-line").first().innerText()).match(/Invoice (\d+)/)?.[1];
  expect(invoiceNumber, `invoice ref of #${first.id}`).toBeTruthy();
  await popup.getByTestId("settlement-query").fill(invoiceNumber!);
  await popup.getByTestId("settlement-search").click();
  await expect(popup.getByTestId("settlement-line")).toHaveCount(2);

  await popup.getByTestId("settlement-query").fill("no-existe-xyz");
  await popup.getByTestId("settlement-query").press("Enter");
  await expect(popup.getByTestId("settlement-no-matches")).toBeVisible();
  await expect(popup.getByTestId("settlement-pager")).toHaveCount(0);

  await popup.getByTestId("settlement-query").fill("");
  await popup.getByTestId("settlement-query").press("Enter");
  await expect(popup.getByTestId("settlement-pager")).toContainText("1–10 of 13");
});

test("AC4 · las fichas Todo · Servicios · Productos · Ajustes cuentan y filtran; «Ajustes» solo aparece si hay ajustes", async ({ page, request }) => {
  const { draft } = await thirteenLines(request);
  const popup = await openPopup(page);
  await expect(popup.getByTestId("settlement-kind-all")).toHaveText("All · 13");
  await expect(popup.getByTestId("settlement-kind-SERVICE")).toHaveText("Services · 12");
  await expect(popup.getByTestId("settlement-kind-PRODUCT")).toHaveText("Products · 1");
  await expect(popup.getByTestId("settlement-kind-ADJUSTMENT")).toHaveCount(0);

  await popup.getByTestId("settlement-kind-PRODUCT").click();
  await expect(popup.getByTestId("settlement-line")).toHaveCount(1);
  await popup.getByTestId("settlement-kind-SERVICE").click();
  await expect(popup.getByTestId("settlement-pager")).toContainText("1–10 of 12");

  // With an adjustment the fourth chip shows up.
  await apiPostJson(request, w.adminToken, `/api/commissions/settlements/${draft.id}/adjustments`, { amount: 5000, reason: "Bono por desempeño" });
  await page.keyboard.press("Escape"); // close the panel and open it again to see the new adjustment
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();
  const again = page.getByRole("dialog").first().getByTestId("commission-settlement-detail");
  await expect(again.getByTestId("settlement-kind-ADJUSTMENT")).toHaveText("Adjustments · 1");
  await again.getByTestId("settlement-kind-ADJUSTMENT").click();
  await expect(again.getByTestId("settlement-adjustment")).toHaveCount(1);
  await expect(again.getByTestId("settlement-adjustment")).toContainText("Bono por desempeño");
});

/** Ana: one kept sale + one sale voided before settling; both are in the same settlement. */
async function keptAndVoided(request: Req) {
  const kept = await issueInvoice(request, w.adminToken, [
    { serviceId: w.service.id, name: w.service.name, price: 100000, professionalId: w.ana.id },
  ]);
  await entriesOfInvoice(request, w.adminToken, kept.id, 1);
  const gone = await issueInvoice(request, w.adminToken, [
    { serviceId: w.product.id, name: w.product.name, price: 100000, professionalId: w.ana.id },
  ]);
  await entriesOfInvoice(request, w.adminToken, gone.id, 1);
  await voidInvoice(request, w.adminToken, gone.id);
  await entriesOfInvoice(request, w.adminToken, gone.id, 2);
  const [draft] = await generateSettlements(request, w.adminToken, [w.ana.id]);
  return draft;
}

test("AC5 · una liquidación Borrador sigue mostrando la venta anulada; una Pagada ya no, y una nota dice cuántas se ocultaron", async ({ page, request }) => {
  const draft = await keptAndVoided(request);

  const popup = await openPopup(page, "DRAFT");
  await expect(popup.getByTestId("settlement-line")).toHaveCount(2);
  await expect(popup.getByText(w.product.name)).toBeVisible();
  await expect(popup.getByTestId("settlement-hidden-voided")).toHaveCount(0);

  await approveSettlementApi(request, w.adminToken, draft.id);
  await apiPostJson(request, w.adminToken, `/api/commissions/settlements/${draft.id}/pay`, {
    paymentMethod: "CASH",
    paidOn: todayYmd(),
    paymentReference: "",
  });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await liquidarTab(page, "PAID");
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-view").click(); // a paid row says «View», not the «Settlement #N» link
  const paid = page.getByRole("dialog").first().getByTestId("commission-settlement-detail");
  await expect(paid.getByTestId("settlement-table")).toBeVisible();
  await expect(paid.getByTestId("settlement-line")).toHaveCount(1);
  await expect(paid.getByText(w.product.name)).toHaveCount(0);
  await expect(paid.getByTestId("settlement-hidden-voided")).toContainText("already paid");
  await expect(paid.getByTestId("settlement-hidden-voided")).toContainText("net Gs. 0");
  await expect(paid.getByTestId("settlement-kind-all")).toHaveText("All · 1");

  // Same in the full page.
  const full = await openFullPage(page);
  await expect(full.getByTestId("settlement-line")).toHaveCount(1);
  await expect(full.getByTestId("settlement-hidden-voided")).toBeVisible();
});

test("AC6 · en el celular es la misma tabla: fecha en cada fila, buscador, fichas y paginador con el dedo, sin desborde", async ({ page, request }) => {
  await thirteenLines(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "settle");
  await liquidarTab(page, "DRAFT");
  await page.setViewportSize({ width: 390, height: 844 });
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();
  const popup = page.getByRole("dialog").first().getByTestId("commission-settlement-detail");
  await expect(popup.getByTestId("settlement-table")).toBeVisible();

  const first = popup.getByTestId("settlement-line").first();
  await expect(first.getByTestId("settlement-line-date")).toBeVisible();
  await expect(first.getByTestId("settlement-line-percent")).toBeHidden();
  await expect(first.getByTestId("settlement-line-base")).toContainText("× 40 %");
  for (const id of ["settlement-search", "settlement-kind-all", "settlement-kind-SERVICE", "settlement-sort"]) {
    const box = await popup.getByTestId(id).boundingBox();
    expect(box?.height ?? 0, id).toBeGreaterThanOrEqual(43);
  }
  await expect(popup.getByTestId("settlement-pager")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  const full = await openFullPage(page);
  await expect(full.getByTestId("settlement-pager")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
