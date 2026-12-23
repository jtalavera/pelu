import { expect, test, type Locator, type Page } from "@playwright/test";
import { apiPostJson } from "../../fixtures/api";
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

/**
 * HU-COM-41 · Detalle de liquidación: una sola tabla, igual en la ventana y en pantalla completa
 * (requirements/user_stories/HU-COM-41-liquidacion-tabla-unica.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-41");
  await applyChanges(request, w.adminToken, [
    { scope: "BASE", value: "NET_OF_TAX" },
    { scope: "DEFAULT_SERVICE", value: "40" },
    { scope: "DEFAULT_PRODUCT", value: "10" },
  ]);
  const inv = await issueInvoice(request, w.adminToken, [
    { serviceId: w.service.id, name: w.service.name, price: 100000, professionalId: w.ana.id },
    { serviceId: w.product.id, name: w.product.name, price: 100000, professionalId: w.ana.id },
  ]);
  await entriesOfInvoice(request, w.adminToken, inv.id, 2);
});

type Req = Parameters<typeof issueInvoice>[0];

/** Draft with two lines, plus a manual adjustment so the three kinds of row are there. */
async function draftWithAdjustment(request: Req) {
  const [draft] = await generateSettlements(request, w.adminToken, [w.ana.id]);
  await apiPostJson(request, w.adminToken, `/api/commissions/settlements/${draft.id}/adjustments`, {
    amount: 5000,
    reason: "Bono por desempeño",
  });
  return draft;
}

async function openPopup(page: Page) {
  await loginAdminUi(page, w);
  await openCommissions(page, "settle");
  await liquidarTab(page, "DRAFT");
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();
  const dialog = page.getByRole("dialog").first();
  await expect(dialog.getByTestId("settlement-panel")).toBeVisible();
  return dialog.getByTestId("commission-settlement-detail");
}

async function openFullPage(page: Page) {
  const dialog = page.getByRole("dialog").first();
  await dialog.getByTestId("settlement-panel-fullpage").click();
  const detail = page.getByTestId("commission-settlement-detail");
  await expect(page.getByTestId("settlement-back")).toBeVisible();
  await expect(detail).toBeVisible();
  return detail;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const rightGap = async (card: Locator, cell: Locator) => {
  const c = (await card.boundingBox())!;
  const b = (await cell.boundingBox())!;
  return Math.round(c.x + c.width - (b.x + b.width));
};

test("AC1 · AC2 · la ventana y la pantalla completa muestran la misma tabla, con filas de dos renglones", async ({ page, request }) => {
  await draftWithAdjustment(request);
  const popup = await openPopup(page);
  const popupLines = popup.getByTestId("settlement-lines");
  const popupText = norm(await popupLines.innerText());
  const popupRows = await popup.getByTestId("settlement-line").count();

  // Each sale: name, tag, «Invoice N · Gs. base … × %», % and commission.
  const first = popup.getByTestId("settlement-line").first();
  await expect(first).toContainText("Invoice");
  await expect(first.getByTestId("settlement-line-base")).toContainText("× 40 %");
  await expect(first.getByTestId("settlement-line-percent")).toHaveText("40 %");
  await expect(popup.getByTestId("settlement-line-product")).toHaveCount(1);

  const full = await openFullPage(page);
  const fullLines = full.getByTestId("settlement-lines");
  expect(norm(await fullLines.innerText())).toBe(popupText);
  expect(await full.getByTestId("settlement-line").count()).toBe(popupRows);
  expect(popupRows).toBe(2);
});

test("AC3 · cada día es una tarjeta con una franja: fecha a la izquierda y «Day total» a la derecha, sin línea de tiempo", async ({ page, request }) => {
  await draftWithAdjustment(request);
  const popup = await openPopup(page);

  const checkDay = async (scope: Locator) => {
    const day = scope.getByTestId("settlement-day").first();
    const header = day.getByTestId("settlement-day-header");
    await expect(header).toBeVisible();
    await expect(header.getByRole("heading", { level: 3 })).toBeVisible();
    await expect(header.getByRole("heading", { level: 3 })).toHaveText(/\d/);
    await expect(header).toContainText("Day total");
    await expect(header.getByTestId("settlement-day-total")).toHaveText("Gs. 50.455");
    // No date column nor dot/line outside the card: the day is just the card.
    await expect(day.locator(".size-3.rounded-full")).toHaveCount(0);
    const dayBox = (await day.boundingBox())!;
    const headerBox = (await header.boundingBox())!;
    expect(Math.abs(headerBox.x - dayBox.x)).toBeLessThanOrEqual(3); // the band spans the whole day: nothing sits to its left
    expect(Math.abs(headerBox.width - dayBox.width)).toBeLessThanOrEqual(4);
  };
  await checkDay(popup);
  await checkDay(await openFullPage(page));
});

test("AC4 · AC5 · los % y las comisiones quedan alineados en todas las filas y en las dos presentaciones; el ajuste va en su día", async ({ page, request }) => {
  await draftWithAdjustment(request);
  const popup = await openPopup(page);

  const gaps = async (scope: Locator) => {
    const card = scope.getByTestId("settlement-day").first();
    const amounts = card.locator("[data-testid='settlement-line-amount'], [data-testid='settlement-adjustment-amount']");
    const out: number[] = [];
    for (let i = 0; i < (await amounts.count()); i++) out.push(await rightGap(card, amounts.nth(i)));
    return out;
  };
  const popupGaps = await gaps(popup);
  expect(popupGaps).toHaveLength(3); // two sales + the adjustment
  expect(new Set(popupGaps).size).toBe(1); // with and without ⋮, sale or adjustment: one column

  const adjustment = popup.getByTestId("settlement-day").first().getByTestId("settlement-adjustment");
  await expect(adjustment).toContainText("Bono por desempeño");
  await expect(adjustment.getByTestId("settlement-adjustment-amount")).toContainText("+Gs. 5.000");

  const full = await openFullPage(page);
  const fullGaps = await gaps(full);
  expect(new Set(fullGaps).size).toBe(1);
  expect(fullGaps[0]).toBe(popupGaps[0]); // same padding and same columns in both
});

test("AC6 · en el celular es la misma tabla: la columna «%» se oculta, el % sigue en «base × %» y nada desborda", async ({ page, request }) => {
  await draftWithAdjustment(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "settle");
  await liquidarTab(page, "DRAFT");
  await page.setViewportSize({ width: 390, height: 844 });
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();
  const popup = page.getByRole("dialog").first().getByTestId("commission-settlement-detail");
  await expect(popup).toBeVisible();

  const line = popup.getByTestId("settlement-line").first();
  await expect(line.getByTestId("settlement-line-base")).toContainText("× 40 %");
  await expect(line.getByTestId("settlement-line-percent")).toBeHidden();
  await expect(popup.getByTestId("settlement-day-header").first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const full = await openFullPage(page);
  const fullLine = full.getByTestId("settlement-line").first();
  await expect(fullLine.getByTestId("settlement-line-base")).toContainText("× 40 %");
  await expect(fullLine.getByTestId("settlement-line-percent")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
