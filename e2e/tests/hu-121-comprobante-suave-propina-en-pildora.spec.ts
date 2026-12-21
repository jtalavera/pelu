import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiGetJson, apiPostJson } from "../fixtures/api";
import { loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";
import { goToBillingHome } from "../fixtures/billing";

/**
 * HU-121 · Detalle del comprobante: propina fuera de la cuenta (pastilla + hoja) y total/cobrado claros.
 * requirements/user_stories/HU-121-comprobante-suave-propina-en-pildora.md
 *
 * El estado de SIFEN como línea de texto (criterio 1) lo cubren hu-120-comprobante-estado-y-hoja.spec.ts
 * e issue-175-corregir-y-reenviar.spec.ts; el aviso sin caja (criterio 5), hu-73-propina-despues-de-emitir.spec.ts.
 *
 * Cobertura por criterio:
 *  AC2+AC3+AC6 con propina cobrada al emitir: monto «Invoice», pastilla «+ 10.000 tip ›» bajo el monto, sin franja,
 *              «Invoice total» y fila «Collected with tip» (110.000 + 10.000 = 120.000), «Includes 10.000 tip» en Pagos
 *  AC3+AC6     sin propina: solo el enlace «+ Register tip», sin pastilla ni fila «Collected with tip»
 *  AC4         la pastilla abre la hoja (quién la recibió, «+ Add another tip», nota) y se cierra con ✕, fondo y Escape
 *  AC4+AC6     registrar y anular desde la hoja actualiza pastilla y «Collected with tip» sin recargar
 *  AC8         móvil (360 px) y tema oscuro: la pastilla mide ≥ 44 px, la hoja entra en la pantalla, sin desplazamiento horizontal
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Propina pastilla", { commissionsEnabled: false });
});

const PRICE = 110000;

/** An invoice by Ana; with `issuanceTip` the tip is entered on the comprobante and paid with it. */
async function invoiceByAna(request: APIRequestContext, issuanceTip = 0) {
  return apiPostJson<{ id: number }>(request, w.adminToken, "/api/invoices", {
    clientId: null,
    clientDisplayName: "Cliente Pastilla E2E",
    clientRucOverride: null,
    discountType: "NONE",
    discountValue: null,
    lines: [
      { serviceId: w.service.id, description: w.service.name, quantity: 1, unitPrice: PRICE, discountType: null, discountValue: null, professionalId: w.ana.id },
    ],
    payments: [{ method: "CASH", amount: PRICE + issuanceTip, cardBrand: null, cardBrandOtherDescription: null }],
    ...(issuanceTip > 0 ? { tipsAmount: issuanceTip, tips: [{ professionalId: w.ana.id, amount: issuanceTip }] } : {}),
  });
}

async function openDetail(page: Page, invoiceId: number) {
  await loginAdminUi(page, w);
  await page.goto("/app/billing");
  await goToBillingHome(page);
  await page.getByTestId(`billing-today-row-${invoiceId}`).click();
  await expect(page.getByTestId("invoice-detail-view")).toBeVisible({ timeout: 30_000 });
}

const chip = (page: Page) => page.getByTestId("invoice-tips-chip");
const collected = (page: Page) => page.getByTestId("invoice-collected-row");
const sheet = (page: Page) => page.getByTestId("invoice-panel-tips");

test("AC2+AC3+AC6: con una propina cobrada al emitir hay una pastilla bajo el monto (sin franja), «Invoice total» 110.000 y «Collected with tip» 120.000", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const inv = await invoiceByAna(request, 10000);
  await openDetail(page, inv.id);

  await expect(chip(page)).toBeVisible();
  await expect(chip(page)).toContainText("+ 10.000 tip");
  // The old three-cell strip and the orange alerts are gone.
  await expect(page.getByTestId("invoice-tips-strip")).toHaveCount(0);
  await expect(page.getByTestId("invoice-tips-detail-toggle")).toHaveCount(0);
  // The chip sits in the header (under the invoice amount), before the items.
  const chipBox = (await chip(page).boundingBox())!;
  const itemsBox = (await page.getByRole("heading", { name: "Items" }).boundingBox())!;
  expect(chipBox.y).toBeLessThan(itemsBox.y);
  // Who got the tip is not on view until the sheet opens.
  await expect(page.getByTestId("invoice-tips-list")).toHaveCount(0);

  await expect(page.getByTestId("invoice-detail-view")).toContainText("Invoice total");
  await expect(collected(page)).toContainText("Collected with tip");
  await expect(collected(page)).toContainText("120.000");
  await expect(page.getByTestId("invoice-payments-include-tip")).toHaveText("Includes 10.000 tip");
});

test("AC3+AC6: sin propina solo queda el enlace «+ Register tip», sin pastilla ni fila «Collected with tip»", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const inv = await invoiceByAna(request);
  await openDetail(page, inv.id);

  await expect(page.getByTestId("invoice-tips-open-form")).toHaveText("+ Register tip");
  await expect(chip(page)).toHaveCount(0);
  await expect(collected(page)).toHaveCount(0);
  await expect(page.getByTestId("invoice-payments-include-tip")).toHaveCount(0);
});

test("AC4: la pastilla abre la hoja con quién recibió la propina y se cierra con ✕, con el fondo y con Escape (solo la hoja)", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const inv = await invoiceByAna(request, 10000);
  await openDetail(page, inv.id);

  await chip(page).click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page)).toContainText("Tip");
  await expect(sheet(page)).toContainText("10.000");
  await expect(sheet(page)).toContainText("Who received it");
  await expect(sheet(page).getByTestId("invoice-tips-list")).toContainText(w.ana.name);
  await expect(sheet(page).getByTestId("invoice-tips-open-form")).toHaveText("+ Add another tip");
  await expect(sheet(page)).toContainText("not part of the invoice");

  await page.getByTestId("invoice-panel-close-tips").click();
  await expect(sheet(page)).toHaveCount(0);

  await chip(page).click();
  await expect(sheet(page)).toBeVisible();
  await page.getByTestId("invoice-panel-scrim").click({ position: { x: 10, y: 10 } });
  await expect(sheet(page)).toHaveCount(0);

  await chip(page).click();
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  // Escape closed only the sheet: the invoice is still there.
  await expect(page.getByTestId("invoice-detail-view")).toBeVisible();
});

test("AC4+AC6: registrar y anular desde la hoja actualiza la pastilla y «Collected with tip» sin recargar", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const inv = await invoiceByAna(request);
  await openDetail(page, inv.id);

  // First tip, from the link: the dialog closes and the sheet opens on the new list.
  await page.getByTestId("invoice-tips-open-form").click();
  const form = page.getByTestId("invoice-tips-form");
  await form.getByTestId("invoice-tips-row").first().getByLabel(/Tip amount/).fill("10000");
  await form.getByTestId("invoice-tips-submit").click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByTestId("invoice-tips-notice")).toBeVisible();
  await expect(sheet(page).getByTestId("invoice-tips-list")).toContainText("10.000");
  await expect(chip(page)).toContainText("+ 10.000 tip");
  await expect(collected(page)).toContainText("120.000");
  // A tip registered later has its own payment method: «Payments» does not claim to include it.
  await expect(page.getByTestId("invoice-payments-include-tip")).toHaveCount(0);

  // A second one, from the sheet's button, adds up.
  await sheet(page).getByTestId("invoice-tips-open-form").click();
  await expect(sheet(page)).toHaveCount(0);
  await page.getByTestId("invoice-tips-form").getByTestId("invoice-tips-row").first().getByLabel(/Tip amount/).fill("5000");
  await page.getByTestId("invoice-tips-form").getByTestId("invoice-tips-submit").click();
  await expect(sheet(page)).toBeVisible();
  await expect(chip(page)).toContainText("+ 15.000 tip");
  await expect(collected(page)).toContainText("125.000");

  // Void both from the sheet: it comes back after each dialog, and the detail goes back to «no tip».
  const tips = await apiGetJson<{ items: { source: string; id: number | null; voided: boolean }[] }>(
    request,
    w.adminToken,
    `/api/invoices/${inv.id}/tips`,
  );
  for (const tip of tips.items.filter((i) => i.source === "LATE" && !i.voided)) {
    await sheet(page).getByTestId(`invoice-tip-void-${tip.id}`).click();
    await page.getByTestId("late-tip-void-reason").fill("Monto mal cargado");
    await page.getByTestId("late-tip-void-confirm").click();
    await expect(page.getByTestId("late-tip-void-dialog")).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
  }
  await page.getByTestId("invoice-panel-close-tips").click();
  await expect(page.getByTestId("invoice-tips")).toHaveAttribute("data-state", "none");
  await expect(chip(page)).toContainText("Tip voided");
  await expect(collected(page)).toHaveCount(0);
});

test("AC8: en el móvil (360 px) y en tema oscuro la pastilla mide al menos 44 px, la hoja entra en la pantalla y no hay desplazamiento horizontal", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const inv = await invoiceByAna(request, 10000);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await openDetail(page, inv.id);

  await expect(page.locator("html")).toHaveClass(/dark/);
  const box = (await chip(page).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(43);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(361);

  await chip(page).click();
  await expect(sheet(page)).toBeVisible();
  const s = (await sheet(page).boundingBox())!;
  expect(s.x).toBeGreaterThanOrEqual(0);
  expect(s.x + s.width).toBeLessThanOrEqual(361);
  expect(s.y + s.height).toBeLessThanOrEqual(741);
  await expect(sheet(page).getByTestId("invoice-tips-list")).toContainText("10.000");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
