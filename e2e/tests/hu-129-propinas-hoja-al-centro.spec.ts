import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiPostJson } from "../fixtures/api";
import { loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";
import { goToBillingHome } from "../fixtures/billing";

/**
 * HU-129 · En el detalle del comprobante, «Propinas» se abre en el medio
 * (requirements/user_stories/HU-129-propinas-hoja-al-centro.md).
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-129", { commissionsEnabled: false });
});

const PRICE = 110000;

async function invoiceWithTip(request: APIRequestContext, tip = 10000) {
  return apiPostJson<{ id: number }>(request, w.adminToken, "/api/invoices", {
    clientId: null,
    clientDisplayName: "Cliente Propina Centro",
    clientRucOverride: null,
    discountType: "NONE",
    discountValue: null,
    lines: [
      { serviceId: w.service.id, description: w.service.name, quantity: 1, unitPrice: PRICE, discountType: null, discountValue: null, professionalId: w.ana.id },
    ],
    payments: [{ method: "CASH", amount: PRICE + tip, cardBrand: null, cardBrandOtherDescription: null }],
    tipsAmount: tip,
    tips: [{ professionalId: w.ana.id, amount: tip }],
  });
}

async function openDetail(page: Page, invoiceId: number) {
  await loginAdminUi(page, w);
  await page.goto("/app/billing");
  await goToBillingHome(page);
  await page.getByTestId(`billing-today-row-${invoiceId}`).click();
  await expect(page.getByTestId("invoice-detail-view")).toBeVisible({ timeout: 30_000 });
}

const sheet = (page: Page) => page.getByTestId("invoice-panel-tips");
const dialog = (page: Page) => page.getByRole("dialog").first();

/** The sheet's box against the invoice dialog it floats over. */
async function boxes(page: Page) {
  const s = (await sheet(page).boundingBox())!;
  const d = (await dialog(page).boundingBox())!;
  return { s, d, gapTop: s.y - d.y, gapBottom: d.y + d.height - (s.y + s.height) };
}

test("AC1 · AC5 · la hoja de propinas se abre centrada en el detalle, con el fondo atenuado y el mismo contenido", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const inv = await invoiceWithTip(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openDetail(page, inv.id);

  await page.getByTestId("invoice-tips-chip").click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page)).toHaveAttribute("data-placement", "center");
  await expect(page.getByTestId("invoice-panel-scrim")).toBeVisible();

  const { gapTop, gapBottom, s, d } = await boxes(page);
  // Floating in the middle: room above and below, and equal (±24 px), never glued to the bottom edge.
  expect(gapTop, "no room above the sheet").toBeGreaterThan(20);
  expect(gapBottom, "the sheet is glued to the bottom").toBeGreaterThan(20);
  expect(Math.abs(gapTop - gapBottom)).toBeLessThanOrEqual(24);
  expect(s.x).toBeGreaterThanOrEqual(d.x);
  expect(s.x + s.width).toBeLessThanOrEqual(d.x + d.width + 1);

  // AC5 — same content as before.
  await expect(sheet(page).getByTestId("invoice-tips-list")).toContainText(w.ana.name);
  await expect(sheet(page).getByTestId("invoice-tips-list")).toContainText("10.000");
  await expect(sheet(page).getByTestId("invoice-tips-open-form")).toHaveText("+ Add another tip");
  await expect(sheet(page)).toContainText("not part of the invoice");
});

test("AC2 · se cierra con ✕, con el fondo y con Escape (solo la hoja)", async ({ page, request }) => {
  test.setTimeout(120_000);
  const inv = await invoiceWithTip(request);
  await openDetail(page, inv.id);
  const chip = page.getByTestId("invoice-tips-chip");

  await chip.click();
  await page.getByTestId("invoice-panel-close-tips").click();
  await expect(sheet(page)).toHaveCount(0);

  await chip.click();
  await page.getByTestId("invoice-panel-scrim").click({ position: { x: 10, y: 10 } });
  await expect(sheet(page)).toHaveCount(0);

  await chip.click();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByTestId("invoice-detail-view")).toBeVisible();
});

test("AC3 · en el celular (360 px) y en tema oscuro queda centrada, entra completa y no hay desborde", async ({ page, request }) => {
  test.setTimeout(120_000);
  const inv = await invoiceWithTip(request);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await openDetail(page, inv.id);
  await expect(page.locator("html")).toHaveClass(/dark/);

  await page.getByTestId("invoice-tips-chip").click();
  await expect(sheet(page)).toBeVisible();
  const { s, gapTop, gapBottom } = await boxes(page);
  expect(s.x).toBeGreaterThanOrEqual(0);
  expect(s.x + s.width).toBeLessThanOrEqual(361);
  expect(s.y).toBeGreaterThanOrEqual(0);
  expect(s.y + s.height).toBeLessThanOrEqual(741);
  expect(Math.abs(gapTop - gapBottom), "not centered on the phone").toBeLessThanOrEqual(30);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("AC4 · «Compartir» sigue subiendo desde abajo", async ({ page, request }) => {
  test.setTimeout(120_000);
  const inv = await invoiceWithTip(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openDetail(page, inv.id);

  await page.getByRole("button", { name: "Share" }).click();
  const share = page.getByTestId("invoice-panel-share");
  await expect(share).toBeVisible();
  await expect(share).toHaveAttribute("data-placement", "bottom");
  const s = (await share.boundingBox())!;
  const d = (await dialog(page).boundingBox())!;
  expect(d.y + d.height - (s.y + s.height), "the share sheet should sit at the bottom").toBeLessThanOrEqual(4);
});
