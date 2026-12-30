import { rucFor } from "../fixtures/ruc";
import { expect, test } from "@playwright/test";
import { apiBaseUrl, apiPostJson, authHeaders, ensureActiveFiscalStampForInvoices, ensureCashSessionOpenApi, loginAsDemoApi, seedCategoryServiceProfessional, putBusinessProfileApi } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { ensureCashSessionOpen, fillPaymentAmount, goToBillingHome, withThousands } from "../fixtures/billing";
import {
  clickIssueInvoiceAndExpectSuccess,
  pdfContainsText,
  pickServiceLine,
  ensurePaymentMethodChosen,
} from "../fixtures/invoice";

async function setBusinessRuc(request: import("@playwright/test").APIRequestContext, token: string) {
  await putBusinessProfileApi(request, {
    businessName: "Demo salon",
    ruc: "80000005-6",
    address: null,
    phone: null,
    contactEmail: null,
    logoDataUrl: null,
  });
}

async function fetchInvoicePdf(
  request: import("@playwright/test").APIRequestContext,
  token: string,
  invoiceId: number,
): Promise<Buffer> {
  const res = await request.get(`${apiBaseUrl()}/api/invoices/${invoiceId}/pdf`, {
    headers: authHeaders(token),
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return Buffer.from(await res.body());
}

test.describe("Issue #96 · 'Sin nombre' cuando no se solicita factura con RUC", () => {
  test("cliente seleccionado con nombre y RUC en blanco imprime 'Sin nombre' y RUC vacío", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    await setBusinessRuc(request, token);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    const seed = await seedCategoryServiceProfessional(request, token);

    // Client has a real profile name + RUC — both must NOT leak into the PDF once cleared.
    // RUC must be unique per run: the Client entity enforces per-tenant RUC uniqueness, and this
    // spec can run alongside others (e.g. issue-53) that also create a client with a RUC.
    const clientRuc = rucFor(`800${Date.now()}`);
    const client = await apiPostJson<{ id: number; fullName: string }>(
      request,
      token,
      "/api/clients",
      {
        fullName: `E2E Issue96 ${Date.now()}`,
        phone: null,
        email: null,
        ruc: clientRuc,
      },
    );

    await loginAsDemo(page);
    await ensureCashSessionOpen(page);
    await goToBillingHome(page);
    await page.getByRole("button", { name: "New Invoice" }).click();
    await page.getByLabel("Search or select client").fill(client.fullName.slice(0, 8));
    await page.getByRole("button", { name: client.fullName }).click();

    // Selecting the client auto-fills both fields — clear them to test the blank scenario.
    await expect(page.locator("#client-display-name")).toHaveValue(client.fullName);
    await expect(page.locator("#client-identity-document-number")).toHaveValue(withThousands(clientRuc));
    await page.locator("#client-display-name").fill("");
    await page.locator("#client-identity-document-number").fill("");

    await pickServiceLine(page, seed.serviceFullName, 0);
    await page.locator("#line-price-0").fill("9000");
    await fillPaymentAmount(page, "9000");
    const issued = await clickIssueInvoiceAndExpectSuccess(page);

    const pdf = await fetchInvoicePdf(request, token, issued.id);
    expect(pdfContainsText(pdf, "Sin nombre")).toBe(true);
    expect(pdfContainsText(pdf, clientRuc)).toBe(false);
    expect(pdfContainsText(pdf, client.fullName)).toBe(false);
  });

  test("sin elegir cliente (Sin nombre por defecto) 'Issue invoice' queda habilitado", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    await setBusinessRuc(request, token);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    const seed = await seedCategoryServiceProfessional(request, token);

    await loginAsDemo(page);
    await ensureCashSessionOpen(page);
    await goToBillingHome(page);
    await page.getByRole("button", { name: "New Invoice" }).click();

    await pickServiceLine(page, seed.serviceFullName, 0);
    await page.locator("#line-price-0").fill("9000");
    await fillPaymentAmount(page, "9000");
    await ensurePaymentMethodChosen(page);

    // Redesign: no client picked from the search field means "No name" — it no longer needs a
    // checkbox, so the button is enabled as soon as there is an item and a payment method.
    await expect(page.getByTestId("billing-client-default")).toBeVisible();
    await expect(page.getByRole("button", { name: "Issue invoice" })).toBeEnabled();
    await clickIssueInvoiceAndExpectSuccess(page);
  });
});
