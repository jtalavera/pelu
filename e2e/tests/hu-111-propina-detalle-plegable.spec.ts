import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiGetJson, apiPostJson } from "../fixtures/api";
import { loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";
import { goToBillingHome } from "../fixtures/billing";

/**
 * HU-111 · Detalle del comprobante: quién recibió la propina va plegado.
 * requirements/user_stories/HU-111-propina-detalle-plegable.md
 *
 * Cobertura por criterio:
 *  AC1 con propina, el detalle muestra solo el enlace «Show who received the tip» (la franja ya trae el monto)
 *  AC2 al tocarlo se despliega la lista (quién, cómo se pagó y monto) y el enlace pasa a «Hide…»; volver a tocarlo la pliega
 *  AC3 «+ Add another tip» está siempre a la vista, con la lista plegada o abierta
 *  AC4 «Void» solo se alcanza con la lista abierta, y anular deja la lista abierta
 *  AC5 sin propina no hay enlace: queda la línea «Tip · not registered»
 *  AC6 móvil (360 px) y tema oscuro: el enlace mide al menos 44 px y no hay desplazamiento horizontal
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Propina plegable", { commissionsEnabled: false });
});

const PRICE = 110000;

async function invoiceByAna(request: APIRequestContext, issuanceTip = 0) {
  return apiPostJson<{ id: number }>(request, w.adminToken, "/api/invoices", {
    clientId: null,
    clientDisplayName: "Cliente Plegable E2E",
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

const toggle = (page: Page) => page.getByTestId("invoice-tips-detail-toggle");
const list = (page: Page) => page.getByTestId("invoice-tips-list");

test("AC1+AC2+AC3: plegado por defecto con la franja del monto; se despliega y se pliega a pedido; «+ Add another tip» siempre a la vista", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const inv = await invoiceByAna(request, 10000);
  await openDetail(page, inv.id);

  // Folded: the strip carries the amount, the list is not there, the link says what it opens.
  await expect(page.getByTestId("invoice-tips-strip-tip")).toContainText("10.000");
  await expect(toggle(page)).toHaveText(/Show who received the tip/);
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByTestId("invoice-tips-open-form")).toHaveText("+ Add another tip");
  const folded = (await page.getByTestId("invoice-detail-view").boundingBox())!;

  await toggle(page).click();
  await expect(toggle(page)).toHaveText(/Hide who received the tip/);
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
  await expect(list(page)).toContainText(w.ana.name);
  await expect(list(page)).toContainText("10.000");
  await expect(page.getByTestId("invoice-tips-open-form")).toHaveText("+ Add another tip");
  const open = (await page.getByTestId("invoice-detail-view").boundingBox())!;
  expect(open.height).toBeGreaterThan(folded.height);

  await toggle(page).click();
  await expect(list(page)).toHaveCount(0);
  await expect(toggle(page)).toHaveText(/Show who received the tip/);
});

test("AC4: «Void» solo se alcanza con la lista abierta y anular deja la lista abierta", async ({ page, request }) => {
  test.setTimeout(120_000);
  const inv = await invoiceByAna(request);
  await apiPostJson(request, w.adminToken, `/api/invoices/${inv.id}/tips`, {
    tips: [{ professionalId: w.ana.id, amount: 8000, paymentMethod: "CASH" }],
  });
  await openDetail(page, inv.id);
  const tips = await apiGetJson<{ items: { source: string; id: number | null; voided: boolean }[] }>(
    request,
    w.adminToken,
    `/api/invoices/${inv.id}/tips`,
  );
  const tipId = tips.items.find((i) => i.source === "LATE")!.id!;

  await expect(page.getByTestId(`invoice-tip-void-${tipId}`)).toHaveCount(0);
  await toggle(page).click();
  await page.getByTestId(`invoice-tip-void-${tipId}`).click();
  await page.getByTestId("late-tip-void-reason").fill("Monto mal cargado");
  await page.getByTestId("late-tip-void-confirm").click();
  await expect(page.getByTestId("late-tip-void-dialog")).toHaveCount(0);

  // Still open, now showing the voided line.
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId(`invoice-tip-${tipId}`)).toContainText("Voided");
});

test("AC5: sin propina no hay enlace de detalle: queda la línea «Tip · not registered»", async ({ page, request }) => {
  test.setTimeout(90_000);
  const inv = await invoiceByAna(request);
  await openDetail(page, inv.id);

  await expect(page.getByTestId("invoice-tips-empty")).toContainText("Tip · not registered");
  await expect(toggle(page)).toHaveCount(0);
});

test("AC6: en el móvil (360 px) y en tema oscuro el enlace mide al menos 44 px y no hay desplazamiento horizontal", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const inv = await invoiceByAna(request, 10000);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await openDetail(page, inv.id);

  await expect(page.locator("html")).toHaveClass(/dark/);
  const box = (await toggle(page).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(43);
  expect(box.x + box.width).toBeLessThanOrEqual(361);
  await toggle(page).click();
  await expect(list(page)).toContainText("10.000");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
