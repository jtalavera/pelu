import { expect, test } from "@playwright/test";
import {
  API_BASE,
  apiPostJson,
  authHeaders,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { revealFichaCard } from "../fixtures/dashboard";

/**
 * HU-131 · «Cobrar» una ficha con la caja cerrada deja abrir la caja ahí mismo
 * (requirements/user_stories/HU-131-cobrar-sin-caja-abrir-caja.md).
 */
test.describe.configure({ mode: "serial" });

test.afterAll(async ({ request }) => {
  const token = await loginAsDemoApi(request);
  await ensureCashSessionOpenApi(request, token); // the other specs need an open cash register
});

test("AC1·AC2·AC3 · sin caja, «Cobrar» ofrece «Open cash register»; al abrirla vuelve a la factura con la ficha cargada", async ({ page, request }) => {
  const token = await loginAsDemoApi(request);
  await ensureActiveFiscalStampForInvoices(request, token);
  const seed = await seedCategoryServiceProfessional(request, token);
  const clientName = `E2E SinCaja ${Date.now()}`;
  const client = await seedClient(request, token, clientName);
  await ensureCashSessionOpenApi(request, token); // so the ficha can be created
  await apiPostJson(request, token, "/api/service-records", {
    clientId: client.id,
    lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId, quantity: 1, unitPrice: 50_000 }],
    tips: [],
  });
  // Close the cash register: the ficha stays, the cash does not.
  const closed = await request.post(`${API_BASE}/api/cash-sessions/close`, { headers: authHeaders(token), data: { countedCashAmount: 0 } });
  expect(closed.ok(), await closed.text()).toBeTruthy();

  await loginAsDemo(page);
  await page.goto("/app/hoy");
  const row = await revealFichaCard(page, clientName);
  await row.getByRole("button", { name: /^Charge/ }).click();

  // AC1 · the message AND a way out.
  const blocked = page.getByTestId("billing-invoice-no-cash");
  await expect(blocked).toContainText("No cash register is open");
  const openCash = page.getByTestId("billing-invoice-open-cash");
  await expect(openCash).toBeVisible();

  // AC2 · it leads to the form that opens the cash.
  await openCash.click();
  await expect(page.locator("#billing-open-session")).toBeVisible();
  await page.getByLabel("Initial cash amount").fill("50000");
  await page.getByRole("button", { name: "Open cash register" }).click();

  // AC3 · back at the invoice, with the client of the ficha.
  await expect(page.getByTestId("billing-invoice-no-cash")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByText(clientName).first()).toBeVisible();
});
