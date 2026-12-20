import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiGetJson, apiPostJson } from "../fixtures/api";
import { loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";
import { goToBillingHome } from "../fixtures/billing";
import { showTipsDetail } from "../fixtures/ui";

/**
 * HU-109 · Detalle del comprobante: la propina se nota (franja «Comprobante + Propina = Cobrado»).
 * requirements/user_stories/HU-109-comprobante-franja-con-la-cuenta.md
 *
 * Cobertura por criterio:
 *  AC1 con propina: la franja bajo el encabezado con Comprobante / + Propina / = Cobrado
 *  AC2 sin propina: no hay franja
 *  AC3 «Pagos» aclara «Includes … tip» solo si la propina se cobró al emitir
 *  AC4 las filas de propina en el detalle plegable (HU-111)
 *  AC5 la franja sigue a las propinas (registrar y anular) sin recargar
 *  AC6 móvil (360 px) y tema oscuro sin desplazamiento horizontal
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Franja propina", { commissionsEnabled: false });
});

const PRICE = 110000;

/** An invoice by Ana; with `issuanceTip` the tip is entered on the comprobante and paid with it. */
async function invoiceByAna(request: APIRequestContext, issuanceTip = 0) {
  return apiPostJson<{ id: number }>(request, w.adminToken, "/api/invoices", {
    clientId: null,
    clientDisplayName: "Cliente Franja E2E",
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

const strip = (page: Page) => page.getByTestId("invoice-tips-strip");

test("AC1+AC3+AC4: con una propina cobrada al emitir la franja suma 110.000 + 10.000 = 120.000, «Pagos» la aclara y la fila queda en el detalle plegable", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const inv = await invoiceByAna(request, 10000);
  await openDetail(page, inv.id);

  await expect(strip(page)).toBeVisible();
  await expect(page.getByTestId("invoice-tips-strip-invoice")).toContainText("Invoice");
  await expect(page.getByTestId("invoice-tips-strip-invoice")).toContainText("110.000");
  await expect(page.getByTestId("invoice-tips-strip-tip")).toContainText("+ Tip");
  await expect(page.getByTestId("invoice-tips-strip-tip")).toContainText("10.000");
  await expect(page.getByTestId("invoice-tips-strip-total")).toContainText("= Collected");
  await expect(page.getByTestId("invoice-tips-strip-total")).toContainText("120.000");

  // It sits right under the header, before the items.
  const stripBox = (await strip(page).boundingBox())!;
  const itemsBox = (await page.getByRole("heading", { name: "Items" }).boundingBox())!;
  expect(stripBox.y).toBeLessThan(itemsBox.y);

  // «Pagos»: the cash payment already contains the tip.
  await expect(page.getByTestId("invoice-payments-include-tip")).toHaveText("Includes 10.000 tip");

  // HU-111: who got the tip is folded behind «Show who received the tip» until it is asked for.
  await expect(page.getByTestId("invoice-tips-list")).toHaveCount(0);
  await showTipsDetail(page);
  const tipsFor = page.getByTestId("invoice-tips-for");
  await expect(tipsFor).toContainText(w.ana.name);
  await expect(tipsFor).toContainText("10.000");
  await expect(page.getByTestId("invoice-tips-open-form")).toHaveText("+ Add another tip");
});

test("AC2: sin propina no hay franja ni aclaración, y queda la línea «Tip · not registered»", async ({ page, request }) => {
  test.setTimeout(90_000);
  const inv = await invoiceByAna(request);
  await openDetail(page, inv.id);

  await expect(page.getByTestId("invoice-tips-empty")).toContainText("Tip · not registered");
  await expect(strip(page)).toHaveCount(0);
  await expect(page.getByTestId("invoice-payments-include-tip")).toHaveCount(0);
  await expect(page.getByTestId("invoice-tips-for")).toHaveCount(0);
});

test("AC3+AC5: una propina posterior aparece en la franja sin recargar, no dice «Includes», se suma y desaparece al anularla", async ({
  page,
  request,
}) => {
  test.setTimeout(150_000);
  const inv = await invoiceByAna(request);
  await openDetail(page, inv.id);
  await expect(strip(page)).toHaveCount(0);

  // Register a late tip from the dialog: the strip shows up on its own.
  await page.getByTestId("invoice-tips-open-form").click();
  const form = page.getByTestId("invoice-tips-form");
  await form.getByTestId("invoice-tips-row").first().getByLabel(/Tip amount/).fill("10000");
  await form.getByTestId("invoice-tips-submit").click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(strip(page)).toBeVisible();
  await expect(page.getByTestId("invoice-tips-strip-tip")).toContainText("10.000");
  await expect(page.getByTestId("invoice-tips-strip-total")).toContainText("120.000");
  // A late tip has its own payment method: «Pagos» does not claim to include it.
  await expect(page.getByTestId("invoice-payments-include-tip")).toHaveCount(0);

  // A second one adds up.
  await page.getByTestId("invoice-tips-open-form").click();
  await page.getByTestId("invoice-tips-form").getByTestId("invoice-tips-row").first().getByLabel(/Tip amount/).fill("5000");
  await page.getByTestId("invoice-tips-form").getByTestId("invoice-tips-submit").click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByTestId("invoice-tips-strip-tip")).toContainText("15.000");
  await expect(page.getByTestId("invoice-tips-strip-total")).toContainText("125.000");

  // Void both: the strip goes away again.
  const tips = await apiGetJson<{ items: { source: string; id: number | null; voided: boolean }[] }>(
    request,
    w.adminToken,
    `/api/invoices/${inv.id}/tips`,
  );
  await showTipsDetail(page);
  for (const tip of tips.items.filter((i) => i.source === "LATE" && !i.voided)) {
    await page.getByTestId(`invoice-tip-void-${tip.id}`).click();
    await page.getByTestId("late-tip-void-reason").fill("Monto mal cargado");
    await page.getByTestId("late-tip-void-confirm").click();
    await expect(page.getByTestId("late-tip-void-dialog")).toHaveCount(0);
  }
  await expect(strip(page)).toHaveCount(0);
  await expect(page.getByTestId("invoice-tips")).toHaveAttribute("data-state", "none");
});

test("AC6: en el móvil (360 px) y en tema oscuro la franja entra en el ancho, con sus tres números a la vista", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const inv = await invoiceByAna(request, 10000);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await openDetail(page, inv.id);

  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(strip(page)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const box = (await strip(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  for (const id of ["invoice-tips-strip-invoice", "invoice-tips-strip-tip", "invoice-tips-strip-total"]) {
    const cell = (await page.getByTestId(id).boundingBox())!;
    expect(cell.width).toBeGreaterThan(70);
    expect(cell.x + cell.width).toBeLessThanOrEqual(361);
  }
  // The amounts are not cut off with an ellipsis.
  const cut = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid^="invoice-tips-strip-"] span:last-child')).some(
      (el) => (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth,
    ),
  );
  expect(cut).toBe(false);
});
