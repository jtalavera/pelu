import { expect, test, type APIRequestContext } from "@playwright/test";
import { apiPostJson } from "../fixtures/api";
import { loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";

/**
 * Visitas · una factura emitida SIN ficha de servicio también cuenta como visita cuando cobra al
 * menos un servicio. Una venta de solo productos no es una visita, una factura con ficha cuenta una
 * sola vez (la ficha ya es la visita) y una factura anulada no cuenta.
 */
test.describe.configure({ mode: "serial" });

let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Visitas por factura", { commissionsEnabled: false });
});

async function newClient(request: APIRequestContext, fullName: string): Promise<{ id: number; fullName: string }> {
  return apiPostJson(request, w.adminToken, "/api/clients", { fullName, phone: null, email: null, ruc: null });
}

async function invoice(
  request: APIRequestContext,
  clientId: number,
  serviceId: number,
  extra: Record<string, unknown> = {},
): Promise<{ id: number }> {
  return apiPostJson<{ id: number }>(request, w.adminToken, "/api/invoices", {
    clientId,
    clientDisplayName: null,
    clientRucOverride: null,
    discountType: null,
    discountValue: null,
    lines: [
      {
        serviceId,
        description: "E2E visita por factura",
        quantity: 1,
        unitPrice: 110_000,
        discountType: null,
        discountValue: null,
      },
    ],
    payments: [{ method: "CASH", amount: 110_000 }],
    tipsAmount: 0,
    ...extra,
  });
}

test.describe("Visitas por factura sin ficha", () => {
  test("una factura sin ficha con un servicio cuenta como visita; solo productos no", async ({ page, request }) => {
    test.setTimeout(120_000);
    const withService = await newClient(request, `Visita Servicio ${Date.now()}`);
    const onlyProduct = await newClient(request, `Visita Producto ${Date.now()}`);
    await invoice(request, withService.id, w.service.id);
    await invoice(request, onlyProduct.id, w.product.id);

    await loginAdminUi(page, w);
    await page.goto(`/app/clients/${withService.id}`);
    await expect(page.getByTestId("client-header-facts")).toContainText("1 visit");
    await page.goto(`/app/clients/${onlyProduct.id}`);
    await expect(page.getByTestId("client-header-facts")).toContainText("0 visits");

    // The list shows the last visit of the invoice-only client.
    await page.goto("/app/clients");
    await page.locator("#clients-inline-search").fill(withService.fullName);
    const row = page.locator('[data-testid^="client-row-"]').filter({ hasText: withService.fullName });
    await expect(row).toContainText(/Last visit [A-Z][a-z]{2} \d{1,2}, \d{4}/);
  });

  test("una factura con ficha cuenta una sola vez y una factura anulada no cuenta", async ({ page, request }) => {
    test.setTimeout(120_000);
    const client = await newClient(request, `Visita Mixta ${Date.now()}`);
    const rec = await apiPostJson<{ id: number }>(request, w.adminToken, "/api/service-records", {
      clientId: client.id,
      lines: [{ serviceId: w.service.id, professionalId: w.ana.id, quantity: 1, unitPrice: 110_000 }],
      tips: [],
    });
    await invoice(request, client.id, w.service.id, { serviceRecordId: rec.id });
    const voided = await invoice(request, client.id, w.service.id);
    await apiPostJson(request, w.adminToken, `/api/invoices/${voided.id}/void`, { voidReason: "E2E visitas anulada" });

    await loginAdminUi(page, w);
    await page.goto(`/app/clients/${client.id}`);
    await expect(page.getByTestId("client-header-facts")).toContainText("1 visit");
  });
});
