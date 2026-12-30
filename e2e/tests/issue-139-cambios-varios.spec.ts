import { rucFor } from "../fixtures/ruc";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  apiPostJson,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  type SeededSalon,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { openFichaDialog } from "../fixtures/fichas";
import { expectBalance, openWithdrawDialog, propinasMovements } from "../fixtures/propinas";
import { addPaymentMethodRow, choosePaymentMethod, ensureCashSessionOpen, goToBillingHome, goToInvoiceHistory, searchInvoiceHistory, showPaymentAmounts } from "../fixtures/billing";
import { pickServiceLine, ensurePaymentMethodChosen } from "../fixtures/invoice";
import { pickSearchableOption, setControlledInputValue } from "../fixtures/ui";

type ServiceRecordSeed = { id: number; status: string };

/** Creates an open ficha de servicio with a tip for one professional, via the API. */
async function createServiceRecordApi(
  request: APIRequestContext,
  token: string,
  body: {
    clientId: number;
    lines: Array<{ serviceId: number; professionalId: number; unitPrice?: number }>;
    tips?: Array<{ professionalId: number; amount: number }>;
  },
): Promise<ServiceRecordSeed> {
  return apiPostJson<ServiceRecordSeed>(request, token, "/api/service-records", {
    clientId: body.clientId,
    lines: body.lines.map((l) => ({
      serviceId: l.serviceId,
      professionalId: l.professionalId,
      quantity: 1,
      unitPrice: l.unitPrice ?? 50000,
    })),
    tips: body.tips ?? [],
  });
}

test.describe("Issue #139 · Cambios varios en sistema", () => {
  test("AC1 · Fichas de servicio aparece en Gestión, no en Finanzas", async ({ page }) => {
    await loginAsDemo(page);
    const sidebar = page.locator('[data-tour="nav-sidebar"]');
    const links = sidebar.getByRole("link");
    const labels = await links.allTextContents();
    const clientsIdx = labels.findIndex((l) => l.includes("Clients"));
    const serviceRecordsIdx = labels.findIndex((l) => l.includes("Service records"));
    const billingIdx = labels.findIndex((l) => l.includes("Billing"));
    expect(clientsIdx).toBeGreaterThanOrEqual(0);
    expect(serviceRecordsIdx).toBeGreaterThanOrEqual(0);
    expect(billingIdx).toBeGreaterThanOrEqual(0);
    // Now grouped under Management (right after Clients), ahead of the whole Finance section.
    expect(serviceRecordsIdx).toBe(clientsIdx + 1);
    expect(serviceRecordsIdx).toBeLessThan(billingIdx);
  });

  test("AC2 · el RUC no es único: otro cliente puede usar el mismo RUC (p. ej. el de un familiar)", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const ruc = rucFor(`800${Date.now()}`);
    await seedClient(request, token, `E2E139 RUC Dup A ${Date.now()}`, undefined, ruc);

    await loginAsDemo(page);
    await page.goto("/app/clients");
    await page.getByRole("button", { name: "+ New client" }).first().click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Full name").fill(`E2E139 RUC Dup B ${Date.now()}`);
    await dlg.getByTestId("client-more-toggle").click();
    await dlg.getByLabel("Document number").fill(ruc);
    await dlg.getByRole("button", { name: "Save" }).click();
    // It saves: no «same RUC already exists» warning, just the creation toast.
    const toast = page.getByTestId("clients-toast");
    await expect(toast).toContainText("created successfully", { timeout: 10_000 });
    await expect(page.getByText(/same RUC already exists/i)).toHaveCount(0);
  });

  test("AC3 · crear cliente con éxito muestra un mensaje verde", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/clients");
    await page.getByRole("button", { name: "+ New client" }).first().click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Full name").fill(`E2E139 Success ${Date.now()}`);
    await dlg.getByRole("button", { name: "Save" }).click();
    // Redesign: the creation result is a green (success) toast.
    const toast = page.getByTestId("clients-toast");
    await expect(toast).toContainText("created successfully", { timeout: 10_000 });
    await expect(toast).toHaveClass(/success/);
  });

  test("AC4+AC5 · la propina se muestra en rojo (el cobro por defecto la incluye desde el issue 384)", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    const seed: SeededSalon = await seedCategoryServiceProfessional(request, token);
    const client = await seedClient(request, token, `E2E139 Tips ${Date.now()}`);
    await createServiceRecordApi(request, token, {
      clientId: client.id,
      lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId, unitPrice: 50000 }],
      tips: [{ professionalId: seed.professionalId, amount: 4000 }],
    });

    await loginAsDemo(page);
    const dialogAc4 = await openFichaDialog(page, client.fullName);
    await dialogAc4.getByTestId("service-record-generate-invoice").click();

    await expect(page).toHaveURL(/\/app\/billing/);
    await expect(page.getByRole("heading", { name: "Issue Invoice" })).toBeVisible();
    await expect(page.locator("#line-price-0")).toHaveValue("50.000");

    // AC4: the tip label reads "Tip (non-invoiceable)" and renders in red.
    const tipLabel = page.getByText("Tip (non-invoiceable)", { exact: true });
    await expect(tipLabel).toBeVisible();
    await expect(tipLabel).toHaveClass(/text-danger/);
    await expect(page.locator("#billing-tips-amount")).toHaveText("4.000");

    // AC5 (superseded by issue #384): the default Efectivo (CASH) amount covers the 50.000 fiscal
    // total PLUS the 4.000 tip = 54.000, and "Remaining" is 0.
    await showPaymentAmounts(page);
    await expect(page.locator("#pay-amount-0")).toHaveValue("54.000");
    const remainingRow = page.getByText("Remaining", { exact: true }).locator("xpath=..");
    await expect(remainingRow.getByText("0", { exact: true })).toBeVisible();
  });

  test("AC6 · el selector de método de pago bloquea tipos ya usados por otra fila", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    const seed = await seedCategoryServiceProfessional(request, token);

    await loginAsDemo(page);
    await ensureCashSessionOpen(page);
    await goToBillingHome(page);
    await page.getByRole("button", { name: "New Invoice" }).click();
    await page.getByLabel("Search or select client").click();
    await page.getByRole("button", { name: "Occasional client" }).click();
    await page.getByLabel("Client name / business name").fill(`E2E139 AC6 ${Date.now()}`);
    await pickServiceLine(page, seed.serviceFullName, 0);
    await page.locator("#line-price-0").fill("10000");

    // Row 0 starts empty (issue #284): choose CASH. A second row starts empty too and CASH —
    // already used by row 0 — must be disabled in row 1's dropdown.
    await choosePaymentMethod(page, "CASH");
    await addPaymentMethodRow(page);
    await expect(page.locator("#pay-method-1")).toHaveValue("");
    await expect(page.locator("#pay-method-1 option[value='CASH']")).toBeDisabled();
    await expect(page.locator("#pay-method-0 option[value='CASH']")).toBeEnabled();

    // Once every method type is in use, the "Add payment method" button disables itself.
    await addPaymentMethodRow(page);
    await addPaymentMethodRow(page);
    await addPaymentMethodRow(page);
    await expect(page.getByRole("button", { name: "Add payment method" })).toBeDisabled();
  });

  test("AC7 · el campo de nombre de cliente en Facturación se llama Nombre o Razón social", async ({
    page,
  }) => {
    await loginAsDemo(page);
    await ensureCashSessionOpen(page);
    await goToBillingHome(page);
    await page.getByRole("button", { name: "New Invoice" }).click();
    await page.getByLabel("Search or select client").click();
    await page.getByRole("button", { name: "Occasional client" }).click();
    await expect(page.getByLabel("Client name / business name")).toBeVisible();
  });

  test("AC8 · Historial de facturación muestra el cliente seleccionado, no el nombre editado", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    const seed = await seedCategoryServiceProfessional(request, token);
    const client = await seedClient(request, token, `E2E139 Ac8 Client ${Date.now()}`);
    const editedName = `E2E139 EDITED NAME ${Date.now()}`;

    await loginAsDemo(page);
    await ensureCashSessionOpen(page);
    await goToBillingHome(page);
    await page.getByRole("button", { name: "New Invoice" }).click();
    await page.getByLabel("Search or select client").fill(client.fullName.slice(0, 10));
    await page.getByRole("button", { name: client.fullName }).click();
    await expect(page.locator("#client-display-name")).toHaveValue(client.fullName);
    // Editing the free-text name after selecting the client must not affect what the
    // history table shows for CLIENTE — it must keep showing the linked client.
    await page.locator("#client-display-name").fill(editedName);
    await pickServiceLine(page, seed.serviceFullName, 0);
    await page.locator("#line-price-0").fill("10000");

    await ensurePaymentMethodChosen(page);
    const [res] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes("/api/invoices") &&
          r.request().method() === "POST" &&
          !r.url().includes("/void"),
      ),
      page.getByRole("button", { name: "Issue invoice" }).click(),
    ]);
    expect(res.ok(), await res.text()).toBeTruthy();
    await expect(page.getByRole("alert").filter({ hasText: "Invoice issued" })).toBeVisible({
      timeout: 15_000,
    });

    await goToInvoiceHistory(page);
    // Filter by the edited free-text name — the invoice's stored clientDisplayName — so the
    // history table narrows to just this invoice. Scope to the interactive history rows so the
    // (hidden) Cash Register today's-invoices table can't be picked up.
    await searchInvoiceHistory(page, editedName);
    const row = page.locator('[data-testid^="invoice-history-row-"]').filter({ visible: true }).first();
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row).toContainText(client.fullName);
    await expect(row).not.toContainText(editedName);
  });

  test("AC9 · Historial de retiros de propinas muestra fecha y hora", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    const seed = await seedCategoryServiceProfessional(request, token);
    const client = await seedClient(request, token, `E2E139 Withdraw ${Date.now()}`);
    // Close the ficha into an invoice so the tip counts toward the withdrawable balance
    // (Propinas only reports/accumulates CLOSED-record tips).
    const record = await createServiceRecordApi(request, token, {
      clientId: client.id,
      lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId, unitPrice: 40000 }],
      tips: [{ professionalId: seed.professionalId, amount: 8000 }],
    });
    await apiPostJson(request, token, "/api/invoices", {
      clientId: client.id,
      clientDisplayName: null,
      clientRucOverride: null,
      discountType: null,
      discountValue: null,
      lines: [
        {
          serviceId: seed.serviceId,
          description: "E2E service",
          quantity: 1,
          unitPrice: 40000,
          discountType: null,
          discountValue: null,
        },
      ],
      payments: [{ method: "CASH", amount: 40000 + 8000 }],
      serviceRecordId: record.id,
      tipsAmount: 8000,
    });

    await loginAsDemo(page);
    await page.goto("/app/propinas");
    await expectBalance(page, seed.professionalId, "Gs. 8.000");

    await openWithdrawDialog(page, seed.professionalId);
    const amountInput = page.locator("#propinas-withdrawal-amount");
    await setControlledInputValue(amountInput, "8000");
    await page.getByTestId("propinas-withdraw-confirm").click();
    await expect(page.getByTestId("propinas-toast")).toContainText(
      "Withdrawal completed successfully.",
      { timeout: 15_000 },
    );

    const historyRow = propinasMovements(page)
      .filter({ hasText: "Withdrawal" })
      .filter({ hasText: seed.professionalFullName })
      .first();
    await expect(historyRow).toBeVisible({ timeout: 15_000 });
    // A time component (HH:mm), not just a bare date, must be shown for the withdrawal.
    await expect(historyRow).toContainText(/\d{1,2}:\d{2}/);
  });
});
