import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { API_BASE, apiGetJson, apiPostJson, authHeaders, ensureCashSessionOpenApi } from "../fixtures/api";
import {
  loginAdminUi,
  PASSWORD,
  provisionCommissionWorld,
  voidInvoice,
  type CommissionWorld,
} from "../fixtures/commissions";
import { goToCashHistory, openCashPanel } from "../fixtures/billing";

/**
 * HU-115 · Detalle de la caja: «Ver detalle de la caja» abre la lista de comprobantes de esa caja con
 * su propina y medio de pago. Mundo propio por test (tenant nuevo, caja abierta con 50.000).
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Detalle caja", { commissionsEnabled: false });
});

type CashDetail = { id: number; expectedCashAmount: string };
type Invoices = {
  rows: {
    invoiceId: number;
    invoiceNumberFormatted: string;
    total: number;
    issuanceTip: number;
    lateTip: number;
    collected: number;
    tipOnly: boolean;
  }[];
  invoiceCount: number;
  totalInvoiced: number;
  totalIssuanceTips: number;
  totalLateTips: number;
  totalCollected: number;
};

async function postInvoice(
  request: APIRequestContext,
  client: string,
  opts: { method: "CASH" | "DEBIT_CARD"; tip?: number },
): Promise<{ id: number }> {
  const tip = opts.tip ?? 0;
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
        method: opts.method,
        amount: 110000 + tip,
        cardBrand: opts.method === "DEBIT_CARD" ? "VISA" : null,
        cardBrandOtherDescription: null,
      },
    ],
  });
}

const addLateTip = (request: APIRequestContext, invoiceId: number, amount: number) =>
  apiPostJson(request, w.adminToken, `/api/invoices/${invoiceId}/tips`, {
    tips: [{ professionalId: w.ana.id, amount, paymentMethod: "CASH" }],
  });

const currentCash = (request: APIRequestContext) =>
  apiGetJson<CashDetail>(request, w.adminToken, "/api/cash-sessions/current").then((c) =>
    apiGetJson<CashDetail>(request, w.adminToken, `/api/cash-sessions/${c.id}`),
  );

const row = (page: Page, invoiceId: number) =>
  page.locator(`[data-testid="cash-detail-row"][data-invoice-id="${invoiceId}"]`);

/** Cash 110.000 with a 10.000 tip + a 5.000 cash tip afterwards · card 110.000 · cash 110.000 · one voided. */
async function seed(request: APIRequestContext) {
  const a = await postInvoice(request, "Ana Efectivo Propina", { method: "CASH", tip: 10000 });
  const b = await postInvoice(request, "Beatriz Tarjeta", { method: "DEBIT_CARD" });
  const c = await postInvoice(request, "Carla Efectivo", { method: "CASH" });
  const voided = await postInvoice(request, "Anulada Sin Cuenta", { method: "CASH" });
  await voidInvoice(request, w.adminToken, voided.id);
  await addLateTip(request, c.id, 5000);
  return { a, b, c, voided };
}

async function openDetail(page: Page) {
  await loginAdminUi(page, w);
  await page.goto("/app/billing");
  await openCashPanel(page);
  await page.getByTestId("cash-open-detail").click();
  await expect(page.getByTestId("cash-detail-modal")).toBeVisible();
  await expect(page.getByTestId("cash-detail-loading")).toHaveCount(0);
}

test("AC1-5 · la caja abierta lista sus comprobantes con propina, medio de pago y totales que cuadran", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const { a, b, c, voided } = await seed(request);
  const cash = await currentCash(request);
  const api = await apiGetJson<Invoices>(request, w.adminToken, `/api/cash-sessions/${cash.id}/invoices`);

  await openDetail(page);
  await expect(page.getByRole("dialog", { name: "Register invoices" })).toBeVisible();

  // AC3 — one row per issued invoice, newest first; the voided one is not listed.
  const rows = page.getByTestId("cash-detail-row");
  await expect(rows).toHaveCount(3);
  await expect(row(page, voided.id)).toHaveCount(0);
  const ids = await rows.evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-invoice-id"))));
  expect(ids).toEqual([c.id, b.id, a.id]);

  // AC4 — tips: with the invoice, afterwards, none; «Collected» adds them up.
  await expect(row(page, a.id)).toContainText("Ana Efectivo Propina");
  await expect(row(page, a.id).getByTestId("cash-detail-row-methods")).toHaveText("Cash");
  await expect(row(page, a.id).getByTestId("cash-detail-row-tip-issuance")).toHaveText("10.000 with the invoice");
  await expect(row(page, a.id).getByTestId("cash-detail-row-collected")).toHaveText("120.000");
  await expect(row(page, b.id).getByTestId("cash-detail-row-methods")).toHaveText("Debit card");
  await expect(row(page, b.id).getByTestId("cash-detail-row-tip-issuance")).toHaveCount(0);
  await expect(row(page, b.id).getByTestId("cash-detail-row-collected")).toHaveText("110.000");
  await expect(row(page, c.id).getByTestId("cash-detail-row-tip-late")).toHaveText("+5.000 afterwards");
  await expect(row(page, c.id).getByTestId("cash-detail-row-collected")).toHaveText("115.000");

  // AC5 — totals match the endpoint and the register's own figures.
  expect(api.invoiceCount).toBe(3);
  expect(api.totalInvoiced).toBe(330000);
  expect(api.totalIssuanceTips).toBe(10000);
  expect(api.totalLateTips).toBe(5000);
  expect(api.totalCollected).toBe(345000);
  await expect(page.getByTestId("cash-detail-total")).toContainText("Total · 3 invoices");
  await expect(page.getByTestId("cash-detail-total-billed")).toHaveText("330.000");
  await expect(page.getByTestId("cash-detail-total-tips")).toHaveText("15.000");
  await expect(page.getByTestId("cash-detail-total-collected")).toHaveText("345.000");

  // AC2 — the four cards: expected cash = the register's, cash 120.000+110.000+5.000, card 110.000.
  const expectedGs = `Gs. ${Number(cash.expectedCashAmount).toLocaleString("es-PY")}`;
  await expect(page.getByTestId("cash-detail-card-expected")).toContainText(expectedGs);
  await expect(page.getByTestId("cash-detail-card-cash")).toContainText("Gs. 235.000");
  await expect(page.getByTestId("cash-detail-card-other")).toContainText("Gs. 110.000");
  await expect(page.getByTestId("cash-detail-card-tips")).toContainText("Gs. 15.000");
  await expect(page.getByTestId("cash-detail-card-tips")).toContainText("10.000 with the invoice · 5.000 after issuing");
});

test("AC6 · filtros por medio de pago y con propina, con su cantidad, y búsqueda por número o cliente", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const { a, b, c } = await seed(request);
  await openDetail(page);

  await expect(page.getByTestId("cash-detail-filter-all")).toContainText("3");
  await expect(page.getByTestId("cash-detail-filter-cash")).toContainText("2");
  await expect(page.getByTestId("cash-detail-filter-card")).toContainText("1");
  await expect(page.getByTestId("cash-detail-filter-withTip")).toContainText("2");
  // No transfer or other payments in this register → no «Other methods» filter.
  await expect(page.getByTestId("cash-detail-filter-other")).toHaveCount(0);

  await page.getByTestId("cash-detail-filter-card").click();
  await expect(page.getByTestId("cash-detail-row")).toHaveCount(1);
  await expect(row(page, b.id)).toBeVisible();

  await page.getByTestId("cash-detail-filter-withTip").click();
  await expect(page.getByTestId("cash-detail-row")).toHaveCount(2);
  await expect(row(page, a.id)).toBeVisible();
  await expect(row(page, c.id)).toBeVisible();

  await page.getByTestId("cash-detail-filter-all").click();
  await page.getByTestId("cash-detail-search").fill("beatriz");
  await expect(page.getByTestId("cash-detail-row")).toHaveCount(1);
  await expect(row(page, b.id)).toBeVisible();

  // The number matches too, with or without the leading zeros; the search composes with the filter.
  const number = await row(page, b.id).getByTestId("cash-detail-row-number").innerText();
  await page.getByTestId("cash-detail-search").fill(String(Number(number)));
  await expect(row(page, b.id)).toBeVisible();
  await page.getByTestId("cash-detail-filter-cash").click();
  await expect(page.getByTestId("cash-detail-empty-filtered")).toBeVisible();
  await expect(page.getByTestId("cash-detail-empty-filtered")).toHaveText("No invoice matches the filter.");
});

test("AC7 · una propina cobrada en esta caja por un comprobante de otra caja tiene su propia fila", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const old = await postInvoice(request, "Dela Caja Anterior", { method: "CASH" });
  const closed = await request.post(`${API_BASE}/api/cash-sessions/close`, {
    headers: authHeaders(w.adminToken),
    data: { countedCashAmount: 0 },
  });
  expect(closed.ok(), await closed.text()).toBeTruthy();
  await ensureCashSessionOpenApi(request, w.adminToken);
  await addLateTip(request, old.id, 7000);
  const mine = await postInvoice(request, "De Esta Caja", { method: "CASH" });

  await openDetail(page);
  const foreign = row(page, old.id);
  await expect(foreign).toHaveAttribute("data-tip-only", "true");
  await expect(foreign.getByTestId("cash-detail-row-tip-only")).toHaveText("Tip from another register");
  await expect(foreign.getByTestId("cash-detail-row-tip-late")).toHaveText("+7.000 afterwards");
  await expect(foreign.getByTestId("cash-detail-row-collected")).toHaveText("7.000");
  await expect(row(page, mine.id)).toHaveAttribute("data-tip-only", "false");
  // Only the invoice issued in this register counts as an invoice of it.
  await expect(page.getByTestId("cash-detail-total")).toContainText("Total · 1 invoice");
  await expect(page.getByTestId("cash-detail-total-collected")).toHaveText("117.000");
});

test("AC1 · también se abre desde el detalle de una caja cerrada del historial", async ({ page, request }) => {
  test.setTimeout(120_000);
  const a = await postInvoice(request, "Historial Cliente", { method: "CASH", tip: 4000 });
  const closed = await request.post(`${API_BASE}/api/cash-sessions/close`, {
    headers: authHeaders(w.adminToken),
    data: { countedCashAmount: 0 },
  });
  expect(closed.ok(), await closed.text()).toBeTruthy();

  await loginAdminUi(page, w);
  await page.goto("/app/billing");
  await goToCashHistory(page);
  await page.locator('[data-testid^="cash-history-row-"]').first().click();
  await expect(page.getByRole("dialog", { name: "Cash register detail" })).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("cash-open-detail").click();
  await expect(page.getByTestId("cash-detail-modal")).toBeVisible();
  await expect(row(page, a.id)).toContainText("Historial Cliente");
  await expect(row(page, a.id).getByTestId("cash-detail-row-collected")).toHaveText("114.000");
});

test("AC8 · en móvil las filas son tarjetas y en tema oscuro no hay desplazamiento horizontal", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await seed(request);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await openDetail(page);

  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByTestId("cash-detail-row")).toHaveCount(3);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  // The column header is a desktop-only element; the rows stack.
  await expect(page.getByText("Date and time", { exact: true })).toBeHidden();
  const dialogBox = (await page.getByRole("dialog", { name: "Register invoices" }).boundingBox())!;
  expect(dialogBox.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(360);
  // Touch targets: filters, entry button and «Close» are at least 44 px tall.
  for (const id of ["cash-detail-filter-all", "cash-detail-filter-cash", "cash-detail-search"]) {
    const box = (await page.getByTestId(id).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(43.5);
  }
  const close = (await page.getByRole("button", { name: "Close", exact: true }).last().boundingBox())!;
  expect(close.height).toBeGreaterThanOrEqual(43.5);
});

test("AC9 · los textos existen en español", async ({ page, request }) => {
  test.setTimeout(120_000);
  await seed(request);
  // The login fixture forces English on every load, so Spanish is chosen on the login screen and the
  // rest is client-side navigation (no reload).
  await page.addInitScript(() => {
    for (const k of ["business-settings", "calendar", "client-detail", "clients", "dashboard", "fiscal-stamp", "login", "professionals", "services"]) {
      localStorage.setItem(`femme.tour.seen.${k}`, "true");
    }
  });
  await page.goto("/login");
  await page.getByRole("button", { name: "Español" }).click();
  await page.getByLabel("Correo electrónico").fill(w.adminEmail);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.waitForURL(/\/app/, { timeout: 30_000 });
  await page.locator('a[href="/app/billing"]').first().click();
  await page.getByTestId("billing-cash-chip").click({ timeout: 30_000 });
  await page.getByTestId("cash-open-detail").click();
  await expect(page.getByRole("dialog", { name: "Comprobantes de la caja" })).toBeVisible();
  await expect(page.getByTestId("cash-detail-total")).toContainText("Total · 3 comprobantes");
  await expect(page.getByTestId("cash-detail-filter-withTip")).toContainText("Con propina");
});
