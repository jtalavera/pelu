import { expect, test, type APIRequestContext } from "@playwright/test";
import {
  apiBaseUrl,
  apiPostJson,
  authHeaders,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  loginAsDemoApi,
  loginPlatformAdminApi,
  seedCategoryServiceProfessional,
  seedClient,
} from "../fixtures/api";
import { loginAsDemo, loginAsPlatformAdmin } from "../fixtures/auth";
import { openTenantEditSection } from "../fixtures/ui";

// The RUC check digit (módulo 11) is validated where a RUC is typed: SIFEN rejects a wrong one
// with 1309 only after the invoice was issued.

const MESSAGE =
  "The RUC check digit does not match the number. Check the RUC (e.g. 80000005-6).";

/** A RUC whose check digit is wrong, different on every call. */
function wrongRuc(): string {
  const base = String(Date.now()).slice(-8);
  let sum = 0;
  [...base].reverse().forEach((d, i) => (sum += Number(d) * (i + 2)));
  const rest = sum % 11;
  const right = rest > 1 ? 11 - rest : 0;
  return `${base}-${(right + 1) % 10}`;
}

async function expectRejected(request: APIRequestContext, token: string, path: string, data: object) {
  const res = await request.post(`${apiBaseUrl()}${path}`, {
    headers: authHeaders(token),
    data,
  });
  expect(res.status(), await res.text()).toBe(400);
  expect(await res.text()).toContain("INVALID_RUC_CHECK_DIGIT");
}

test.describe("Validación del dígito verificador del RUC", () => {
  test("alta de cliente: avisa que el dígito verificador no coincide", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/clients");
    await page.getByRole("button", { name: "+ New client" }).first().click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Full name").fill("E2E RUC DV");
    await dlg.getByTestId("client-more-toggle").click();
    await dlg.getByLabel("Document number").fill(wrongRuc());
    await dlg.getByRole("button", { name: "Save" }).click();

    await expect(dlg.getByText(MESSAGE)).toBeVisible();
  });

  test("ficha del cliente: no deja cambiar el RUC por uno con el dígito mal", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const client = await seedClient(request, token, `E2E RUC DV Detail ${Date.now()}`);

    await loginAsDemo(page);
    await page.goto(`/app/clients/${client.id}`);
    await page.getByTestId("client-section-fiscal-toggle").click();
    await page.locator("#detail-identity-document-number").fill(wrongRuc());
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page.getByText(MESSAGE)).toBeVisible();
  });

  test("factura nueva: avisa antes de emitir", async ({ page, request }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);

    await loginAsDemo(page);
    await page.goto("/app/billing");
    await page.getByRole("button", { name: "New Invoice" }).click();
    await page.getByLabel("Search or select client").click();
    await page.getByRole("button", { name: "Occasional client" }).click();
    await page.locator("#client-identity-document-number").fill(wrongRuc());
    await page.getByRole("button", { name: /^Issue invoice/ }).click();

    await expect(page.getByText(MESSAGE).first()).toBeVisible();
  });

  test("datos fiscales del salón (plataforma): no deja guardar un RUC con el dígito mal", async ({
    page,
    request,
  }) => {
    const platformToken = await loginPlatformAdminApi(request);
    const headers = authHeaders(platformToken);
    const tiers = (await (
      await request.get(`${apiBaseUrl()}/api/platform/tenants/tiers`, { headers })
    ).json()) as { id: number }[];
    const tenant = await apiPostJson<{ id: number }>(request, platformToken, "/api/platform/tenants", {
      name: `E2E RUC DV ${Date.now()}`,
      domain: null,
      tierId: tiers[0].id,
    });

    await loginAsPlatformAdmin(page);
    await page.goto("/platform/tenants");
    await page.getByTestId(`platform-tenant-row-${tenant.id}`).click();
    const dlg = page.getByRole("dialog", { name: "Edit tenant" });
    await openTenantEditSection(dlg, "billing");
    await dlg.getByTestId("tenant-fiscal-edit").click();
    const form = page.getByRole("dialog", { name: /^Tax data/ });
    await form.getByLabel("RUC", { exact: true }).fill(wrongRuc());
    await form.getByTestId("tenant-fiscal-save").click();

    await expect(form.getByText(MESSAGE)).toBeVisible();
  });

  test("la API rechaza el dígito mal en clientes y en facturas", async ({ request }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    const seed = await seedCategoryServiceProfessional(request, token);
    const ruc = wrongRuc();

    await expectRejected(request, token, "/api/clients", {
      fullName: "E2E RUC DV API",
      phone: null,
      email: null,
      ruc,
    });
    await expectRejected(request, token, "/api/invoices", {
      clientId: null,
      clientDisplayName: "E2E RUC DV API",
      clientRucOverride: ruc,
      lines: [
        {
          serviceId: seed.serviceId,
          description: seed.serviceFullName,
          quantity: 1,
          unitPrice: 55000,
        },
      ],
      payments: [{ method: "CASH", amount: 55000 }],
    });

    // A right check digit goes through.
    await apiPostJson(request, token, "/api/clients", {
      fullName: `E2E RUC DV OK ${Date.now()}`,
      phone: null,
      email: null,
      ruc: "80000005-6",
    });
  });
});
