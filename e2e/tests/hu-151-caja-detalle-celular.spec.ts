import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiPostJson } from "../fixtures/api";
import { loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";
import { openCashPanel } from "../fixtures/billing";

/**
 * HU-151 · «Comprobantes de la caja» legible en el celular.
 * requirements/user_stories/HU-151-caja-detalle-celular.md
 *
 * Cobertura (390 px de ancho salvo que se diga otra cosa):
 *  AC1  cada comprobante tiene «Cobrado», «Facturado» y la propina (o «Sin propina»)
 *  AC2  la fila es compacta y un nombre largo no se corta
 *  AC3  el resumen va 2×2 sin textos de ayuda y el primer comprobante se ve al abrir
 *  AC4  el total tiene «Facturado», «Propinas» y «Cobrado»
 *  AC5  nada se desplaza hacia el lado
 *  AC6  en pantalla ancha no cambia (sin nombres de cifra; las tarjetas conservan su ayuda)
 */
let w: CommissionWorld;
const LONG_NAME = "Ana Efectivo Propina Con Nombre Largo De Cliente Que No Entra";

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Caja celular", { commissionsEnabled: false });
});

async function postInvoice(request: APIRequestContext, client: string, method: "CASH" | "DEBIT_CARD", tip = 0) {
  return apiPostJson<{ id: number }>(request, w.adminToken, "/api/invoices", {
    clientId: null,
    clientDisplayName: client,
    clientRucOverride: null,
    discountType: "NONE",
    discountValue: null,
    lines: [
      {
        serviceId: w.service.id,
        description: w.service.name,
        quantity: 1,
        unitPrice: 110000,
        discountType: null,
        discountValue: null,
        professionalId: w.ana.id,
      },
    ],
    tips: tip > 0 ? [{ professionalId: w.ana.id, amount: tip }] : [],
    payments: [
      {
        method,
        amount: 110000 + tip,
        cardBrand: method === "DEBIT_CARD" ? "VISA" : null,
        cardBrandOtherDescription: null,
      },
    ],
  });
}

async function seedAndOpen(page: Page, request: APIRequestContext, viewport: { width: number; height: number }) {
  await postInvoice(request, LONG_NAME, "CASH", 10000);
  await postInvoice(request, "Beatriz Tarjeta", "DEBIT_CARD");
  const c = await postInvoice(request, "Carla Efectivo", "CASH");
  await apiPostJson(request, w.adminToken, `/api/invoices/${c.id}/tips`, {
    tips: [{ professionalId: w.ana.id, amount: 5000, paymentMethod: "CASH" }],
  });
  await page.setViewportSize(viewport);
  await loginAdminUi(page, w);
  await page.goto("/app/billing");
  await openCashPanel(page);
  await page.getByTestId("cash-open-detail").click();
  await expect(page.getByTestId("cash-detail-modal")).toBeVisible();
  await expect(page.getByTestId("cash-detail-loading")).toHaveCount(0);
}

const body = (page: Page) => page.getByTestId("cash-detail-modal").locator("xpath=..");
const rowOf = (page: Page, name: string) => page.getByTestId("cash-detail-row").filter({ hasText: name });

test("AC1/AC2 · celular: cada comprobante tiene sus cifras con nombre y la fila es compacta", async ({ page, request }) => {
  test.setTimeout(120_000);
  await seedAndOpen(page, request, { width: 390, height: 844 });

  const withTip = rowOf(page, "Ana Efectivo");
  const noTip = rowOf(page, "Beatriz");
  const late = rowOf(page, "Carla");

  // AC1 — «Cobrado», «Facturado» and the tip (pill, or «No tip») are visible, each with its name.
  for (const r of [withTip, noTip, late]) {
    await expect(r.getByText("Collected", { exact: true })).toBeVisible();
    await expect(r.getByText("Billed", { exact: false })).toBeVisible();
  }
  await expect(withTip.getByTestId("cash-detail-row-tip-issuance")).toBeVisible();
  await expect(late.getByTestId("cash-detail-row-tip-late")).toBeVisible();
  await expect(noTip.getByText("No tip", { exact: true })).toBeVisible();
  await expect(noTip.getByTestId("cash-detail-row-collected")).toHaveText("110.000");

  // number · date · method sit on one line (the three cells share the same top).
  const [n, m] = await Promise.all([
    noTip.getByTestId("cash-detail-row-number").boundingBox(),
    noTip.getByTestId("cash-detail-row-methods").boundingBox(),
  ]);
  expect(Math.abs(n!.y - m!.y)).toBeLessThanOrEqual(3);

  // AC2 — a one-line row is compact; a long name wraps instead of being cut.
  const noTipBox = (await noTip.boundingBox())!;
  expect(noTipBox.height).toBeLessThan(125);
  const nameBox = (await withTip.locator("span.break-words").boundingBox())!;
  expect(nameBox.height).toBeGreaterThan(30);
  const nameEl = withTip.locator("span.break-words");
  expect(await nameEl.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("AC3/AC4/AC5 · celular: resumen 2×2, primer comprobante a la vista, total con nombres y sin desborde", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await seedAndOpen(page, request, { width: 390, height: 844 });

  // AC3 — two tiles per row, no help text, and the first invoice is inside the visible part of the dialog.
  const [expected, cash, other] = await Promise.all(
    ["expected", "cash", "other"].map((k) => page.getByTestId(`cash-detail-card-${k}`).boundingBox()),
  );
  expect(Math.abs(expected!.y - cash!.y)).toBeLessThanOrEqual(2);
  expect(cash!.x).toBeGreaterThan(expected!.x + expected!.width - 2);
  expect(other!.y).toBeGreaterThan(expected!.y + expected!.height - 2);
  await expect(page.getByText("Includes tips collected in cash")).toBeHidden();
  const [first, area] = await Promise.all([
    page.getByTestId("cash-detail-row").first().boundingBox(),
    body(page).boundingBox(),
  ]);
  expect(first!.y).toBeGreaterThan(area!.y);
  expect(first!.y + 40).toBeLessThan(area!.y + area!.height); // at least its first line is on screen without scrolling

  // AC4 — the total has the three names over the three figures.
  const total = page.getByTestId("cash-detail-total");
  await total.scrollIntoViewIfNeeded();
  await expect(total.getByText("Billed", { exact: true })).toBeVisible();
  await expect(total.getByText("Tips", { exact: true })).toBeVisible();
  await expect(total.getByText("Collected", { exact: true })).toBeVisible();
  await expect(page.getByTestId("cash-detail-total-billed")).toHaveText("330.000");
  await expect(page.getByTestId("cash-detail-total-tips")).toHaveText("15.000");
  await expect(page.getByTestId("cash-detail-total-collected")).toHaveText("345.000");

  // AC5 — nothing scrolls sideways (dialog body and page), and the dialog fits the screen.
  expect(await body(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const dialog = (await page.getByRole("dialog", { name: "Register invoices" }).boundingBox())!;
  expect(dialog.x).toBeGreaterThanOrEqual(0);
  expect(dialog.x + dialog.width).toBeLessThanOrEqual(390);
});

test("AC6 · pantalla ancha: la tabla y las tarjetas con su ayuda no cambian", async ({ page, request }) => {
  test.setTimeout(120_000);
  await seedAndOpen(page, request, { width: 1280, height: 900 });

  // Four tiles in one row, each with its help text.
  const [t1, t4] = await Promise.all(
    ["expected", "tips"].map((k) => page.getByTestId(`cash-detail-card-${k}`).boundingBox()),
  );
  expect(Math.abs(t1!.y - t4!.y)).toBeLessThanOrEqual(2);
  await expect(page.getByText("Includes tips collected in cash")).toBeVisible();

  // The table keeps its header and the rows have no «Collected» / «Billed» captions.
  await expect(page.getByText("Date and time", { exact: true })).toBeVisible();
  const r = rowOf(page, "Beatriz");
  await expect(r.getByText("Collected", { exact: true })).toBeHidden();
  await expect(r.getByText("Billed", { exact: false })).toBeHidden();
  await expect(r.getByText("No tip", { exact: true })).toBeHidden();
  const total = page.getByTestId("cash-detail-total");
  await expect(total.getByText("Billed", { exact: true })).toBeHidden();

  // Same columns as before: the cells of a row share one baseline (number, method, collected in one line).
  const [n, c] = await Promise.all([
    r.getByTestId("cash-detail-row-number").boundingBox(),
    r.getByTestId("cash-detail-row-collected").boundingBox(),
  ]);
  expect(Math.abs(n!.y - c!.y)).toBeLessThanOrEqual(6);
  expect(c!.x).toBeGreaterThan(n!.x + 500);
});
