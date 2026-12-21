import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { API_BASE, apiGetJson, apiPostJson, authHeaders, seedClient } from "../fixtures/api";
import { clickIssueInvoiceAndExpectSuccess, pickServiceLine } from "../fixtures/invoice";
import {
  issueInvoice,
  loginAdminUi,
  provisionCommissionWorld,
  voidInvoice,
  type CommissionWorld,
} from "../fixtures/commissions";
import { goToBillingHome, pickInvoiceLineProfessional, showPaymentAmounts } from "../fixtures/billing";
import { openFichaByText } from "../fixtures/ui";

/**
 * Subsección "Propinas" del formulario de comprobante (debajo de "Métodos de pago"): igual que en
 * la ficha de servicio, una propina por profesional que atendió los servicios; nunca suma al total
 * de la factura, pero la suma se muestra en rojo. Mundo propio, con el módulo de comisiones
 * deshabilitado (el profesional por línea se puede elegir igual, para poder darle propina).
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Propinas comprobante", { commissionsEnabled: false });
});

async function openNewInvoice(page: Page) {
  await page.goto("/app/billing");
  await goToBillingHome(page);
  await page.getByRole("button", { name: "New Invoice" }).click();
  await page.getByLabel("Search or select client").click();
  await page.getByRole("button", { name: "Occasional client" }).click();
  await page.getByLabel("Client name / business name").fill("Venta Propinas");
}

const balance = async (request: APIRequestContext, professionalId: number) =>
  Number(
    (
      await apiGetJson<{ balance: number }>(
        request,
        w.adminToken,
        `/api/propinas/balance?professionalId=${professionalId}`,
      )
    ).balance,
  );

test("propinas por profesional que atendió: debajo de Métodos de pago, total en rojo y fuera del total de la factura", async ({
  page,
  request,
}) => {
  await loginAdminUi(page, w);
  await openNewInvoice(page);

  // The section is always visible, sits right after the services and before the payment step, and
  // starts empty (no professional yet).
  const tipsSection = page.getByTestId("billing-tips-section");
  await expect(tipsSection.getByRole("heading", { name: "Tips" })).toBeVisible();
  const itemsBox = await page.getByTestId("billing-step-items").boundingBox();
  const paymentsBox = await page.getByRole("heading", { name: "How does the client pay?" }).boundingBox();
  const tipsBox = await tipsSection.boundingBox();
  expect(tipsBox!.y).toBeGreaterThan(itemsBox!.y);
  expect(tipsBox!.y).toBeLessThan(paymentsBox!.y);
  await expect(page.getByTestId("billing-tips-empty")).toBeVisible();

  await pickServiceLine(page, w.service.name, 0);
  // Without the commissions module the professional is still selectable, with no commission hint.
  await pickInvoiceLineProfessional(page, 0, w.ana.name);
  await expect(page.getByTestId("line-no-commission-0")).toHaveCount(0);
  await pickServiceLine(page, w.service2.name, 1);
  await pickInvoiceLineProfessional(page, 1, w.bea.name);
  // A product line's seller does not get a tip row.
  await pickServiceLine(page, w.product.name, 2);
  await pickInvoiceLineProfessional(page, 2, w.ana.name);

  await expect(page.getByTestId("billing-tips-empty")).toHaveCount(0);
  await expect(tipsSection.locator('input[id^="billing-tip-"]')).toHaveCount(2);
  await page.locator(`#billing-tip-${w.ana.id}`).fill("5000");
  await expect(page.locator(`#billing-tip-${w.ana.id}`)).toHaveValue("5.000");
  await page.locator(`#billing-tip-${w.bea.id}`).fill("3000");

  // The sum of tips is shown in red, in the section and in the summary — never in the total.
  await expect(page.getByTestId("billing-tips-total")).toHaveText("8.000");
  await expect(page.getByTestId("billing-tips-total").locator("xpath=..")).toHaveClass(/text-danger/);
  await expect(page.locator("#billing-tips-amount")).toHaveText("8.000");
  await expect(page.locator("#billing-tips-amount")).toHaveClass(/text-danger/);
  await expect(page.getByText("Tip (non-invoiceable)", { exact: true })).toHaveClass(/text-danger/);
  await showPaymentAmounts(page);
  // Issue #384: the amount to collect is the 330.000 total plus the 8.000 of tips.
  await expect(page.locator("#pay-amount-0")).toHaveValue("338.000");
  await expect(page.getByTestId("billing-amount-to-collect")).toHaveText("338.000");

  const inv = await clickIssueInvoiceAndExpectSuccess(page);
  const issued = await apiGetJson<{ total: number; tipsAmount: number }>(
    request,
    w.adminToken,
    `/api/invoices/${inv.id}`,
  );
  expect(Number(issued.total)).toBe(330000);
  expect(Number(issued.tipsAmount)).toBe(8000);

  // The tips count for each professional in Propinas (balance and report).
  expect(await balance(request, w.ana.id)).toBe(5000);
  expect(await balance(request, w.bea.id)).toBe(3000);
  const report = await apiGetJson<{ rows: { professionalId: number; amount: number; clientName: string }[] }>(
    request,
    w.adminToken,
    "/api/propinas/report",
  );
  const anaRow = report.rows.find((r) => r.professionalId === w.ana.id)!;
  expect(Number(anaRow.amount)).toBe(5000);
  expect(anaRow.clientName.toUpperCase()).toContain("VENTA PROPINAS");

  // Voiding the invoice takes its tips out of the professionals' balance.
  await voidInvoice(request, w.adminToken, inv.id);
  expect(await balance(request, w.ana.id)).toBe(0);
});

test("desde una ficha: las propinas se precargan, se pueden corregir y reemplazan a las de la ficha sin duplicarse", async ({
  page,
  request,
}) => {
  const client = await seedClient(request, w.adminToken, `Cliente Propina ${Date.now()}`);
  const record = await apiPostJson<{ id: number }>(request, w.adminToken, "/api/service-records", {
    clientId: client.id,
    lines: [{ serviceId: w.service.id, professionalId: w.ana.id, quantity: 1, unitPrice: 110000 }],
    tips: [{ professionalId: w.ana.id, amount: 4000 }],
  });

  await loginAdminUi(page, w);
  await openFichaByText(page, "Cliente Propina");
  await page.getByTestId("service-record-generate-invoice").click();
  await expect(page).toHaveURL(/\/app\/billing/);

  await expect(page.locator(`#billing-tip-${w.ana.id}`)).toHaveValue("4.000");
  await expect(page.locator("#billing-tips-amount")).toHaveText("4.000");
  await page.locator(`#billing-tip-${w.ana.id}`).fill("6000");
  await expect(page.locator("#billing-tips-amount")).toHaveText("6.000");
  await showPaymentAmounts(page);
  // Issue #384: the payment covers the 110.000 invoiced plus the (corrected) 6.000 tip.
  await expect(page.locator("#pay-amount-0")).toHaveValue("116.000");
  const issued = await clickIssueInvoiceAndExpectSuccess(page);

  // «Comprobante emitido»: the tip kept on the ficha counts as registered, not «Pendiente».
  const panel = page.getByTestId("invoice-tips");
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await expect(panel).toHaveAttribute("data-state", "registered");
  const tips = await apiGetJson<{ total: number; items: { source: string; professionalId: number; amount: number }[] }>(
    request,
    w.adminToken,
    `/api/invoices/${issued.id}/tips`,
  );
  expect(Number(tips.total)).toBe(6000);
  expect(tips.items).toHaveLength(1);
  expect(tips.items[0].source).toBe("ISSUANCE");
  expect(tips.items[0].professionalId).toBe(w.ana.id);

  const closed = await apiGetJson<{ status: string; tips: { professionalId: number; amount: number }[] }>(
    request,
    w.adminToken,
    `/api/service-records/${record.id}`,
  );
  expect(closed.status).toBe("CLOSED");
  expect(closed.tips).toHaveLength(1);
  expect(Number(closed.tips[0].amount)).toBe(6000);
  expect(await balance(request, w.ana.id)).toBe(6000);
});

test("API: solo se aceptan propinas para profesionales asignados a un ítem del comprobante", async ({ request }) => {
  const body = (tips: object[]) => ({
    clientId: null,
    clientDisplayName: "Venta API",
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
    payments: [{ method: "CASH", amount: 110000, cardBrand: null, cardBrandOtherDescription: null }],
    tips,
  });
  const res = await request.post(`${API_BASE}/api/invoices`, {
    headers: authHeaders(w.adminToken),
    data: body([{ professionalId: w.bea.id, amount: 2000 }]),
  });
  expect(res.status()).toBe(400);
  expect(await res.text()).toContain("INVOICE_TIP_PROFESSIONAL_NOT_IN_LINES");
  expect(await balance(request, w.bea.id)).toBe(0);

  // Invoices issued without tips keep working as before.
  await issueInvoice(request, w.adminToken, [{ serviceId: w.service.id, name: w.service.name }]);
  expect(await balance(request, w.ana.id)).toBe(0);
});
