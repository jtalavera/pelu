import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  API_BASE,
  apiPostJson,
  authHeaders,
  createAppointmentApi,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  tomorrowLocalIso,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";

/**
 * HU-140 · Las listas largas de la ventana del cliente se paginan
 * (requirements/user_stories/HU-140-listas-del-cliente-paginadas.md).
 *
 * Un cliente con 11 turnos anteriores (completados) y 11 facturas: una página de 10 y otra de 1.
 */
test.describe.configure({ mode: "serial" });

let clientId = 0;
let clientName = "";

async function seedInvoice(request: APIRequestContext, token: string, serviceId: number, clientId: number) {
  await apiPostJson(request, token, "/api/invoices", {
    clientId,
    clientDisplayName: null,
    clientRucOverride: null,
    discountType: null,
    discountValue: null,
    lines: [{ serviceId, description: "Servicio test", quantity: 1, unitPrice: 5000, discountType: null, discountValue: null }],
    payments: [{ method: "CASH", amount: 5000 }],
  });
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  const token = await loginAsDemoApi(request);
  await ensureActiveFiscalStampForInvoices(request, token);
  await ensureCashSessionOpenApi(request, token);
  const seed = await seedCategoryServiceProfessional(request, token);
  clientName = `E2E140 ${Date.now()}`;
  clientId = (await seedClient(request, token, clientName, `098${String(Date.now()).slice(-7)}`)).id;
  // 11 turnos anteriores: uno por hora, mañana, y se pasan al pasado como completados.
  for (let i = 0; i < 11; i += 1) {
    const appt = await createAppointmentApi(request, token, {
      clientId,
      professionalId: seed.professionalId,
      serviceId: seed.serviceId,
      startAt: tomorrowLocalIso(9 + i, 0),
    });
    const done = await request.post(`${API_BASE}/api/admin/appointment-test-support/${appt.id}/backdate-and-complete/${i + 1}`, {
      headers: authHeaders(token),
    });
    expect(done.ok(), await done.text()).toBeTruthy();
  }
  for (let i = 0; i < 11; i += 1) await seedInvoice(request, token, seed.serviceId, clientId);
});

async function openWindow(page: Page, tab: string) {
  await loginAsDemo(page);
  await page.goto(`/app/clients/${clientId}`);
  const dialog = page.getByRole("dialog", { name: new RegExp(clientName, "i") });
  await expect(dialog).toBeVisible({ timeout: 25_000 });
  await dialog.getByRole("tab", { name: tab, exact: true }).click();
  return dialog;
}

test("AC1 y AC7 · los turnos anteriores van de a 10 por página y ya no hay «Ver más»", async ({ page }) => {
  const dialog = await openWindow(page, "Appointments");
  const items = dialog.getByTestId("client-appointment-item");
  const range = dialog.getByTestId("client-appointments-pager-range");
  await expect(range).toHaveText("1–10 of 11", { timeout: 20_000 });
  await expect(items).toHaveCount(10);
  await expect(dialog.getByTestId("client-appointments-more")).toHaveCount(0);

  await dialog.getByTestId("client-appointments-pager").getByRole("button", { name: "Next" }).click();
  await expect(range).toHaveText("11–11 of 11");
  await expect(items).toHaveCount(1);

  await dialog.getByTestId("client-appointments-pager").getByRole("button", { name: "Previous" }).click();
  await expect(range).toHaveText("1–10 of 11");

  // Cambiar las filas por página vuelve a la primera y muestra todo.
  await dialog.getByLabel("Rows per page:").selectOption("25");
  await expect(range).toHaveText("1–11 of 11");
  await expect(items).toHaveCount(11);
});

test("AC7 · un cliente sin turnos ni facturas no muestra pie de paginación", async ({ page, request }) => {
  const token = await loginAsDemoApi(request);
  const name = `E2E140 vacio ${Date.now()}`;
  const empty = await seedClient(request, token, name, `098${String(Date.now()).slice(-7)}`);
  await loginAsDemo(page);
  await page.goto(`/app/clients/${empty.id}`);
  const dialog = page.getByRole("dialog", { name: new RegExp(name, "i") });
  await dialog.getByRole("tab", { name: "Appointments", exact: true }).click();
  await expect(dialog.getByTestId("client-appointments-empty")).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByTestId("client-appointments-pager")).toHaveCount(0);
  await dialog.getByRole("tab", { name: "Invoices", exact: true }).click();
  await expect(dialog.getByTestId("client-invoices-empty")).toBeVisible();
  await expect(dialog.getByTestId("client-invoices-pager")).toHaveCount(0);
  await expect(dialog.getByTestId("client-invoices-filters")).toHaveCount(0);
});

test("AC2 · las facturas van de a 10 por página", async ({ page }) => {
  const dialog = await openWindow(page, "Invoices");
  const items = dialog.getByTestId("client-invoice-item");
  const range = dialog.getByTestId("client-invoices-pager-range");
  await expect(range).toHaveText("1–10 of 11", { timeout: 20_000 });
  await expect(items).toHaveCount(10);
  await expect(dialog.getByTestId("client-invoices-more")).toHaveCount(0);
  await dialog.getByTestId("client-invoices-pager").getByRole("button", { name: "Next" }).click();
  await expect(range).toHaveText("11–11 of 11");
  await expect(items).toHaveCount(1);
});

test("AC3 y AC4 · buscar por número y filtrar por estado vuelven a la página 1", async ({ page }) => {
  const dialog = await openWindow(page, "Invoices");
  const items = dialog.getByTestId("client-invoice-item");
  const range = dialog.getByTestId("client-invoices-pager-range");
  await expect(range).toHaveText("1–10 of 11", { timeout: 20_000 });

  // Se busca una factura de la segunda página: se muestra sola, en la página 1.
  await dialog.getByTestId("client-invoices-pager").getByRole("button", { name: "Next" }).click();
  await expect(items).toHaveCount(1);
  const number = ((await items.first().getAttribute("aria-label")) ?? "").match(/Open invoice (\d+)/)?.[1] ?? "";
  expect(number).not.toBe("");
  await dialog.getByTestId("client-invoices-search").fill(number);
  await dialog.getByTestId("client-invoices-search").press("Enter");
  await expect(range).toHaveText("1–1 of 1");
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText(number);

  // Sin coincidencias: mensaje y sin pie de paginación.
  await dialog.getByTestId("client-invoices-search").fill("9999999999");
  await dialog.getByTestId("client-invoices-search-submit").click();
  await expect(dialog.getByTestId("client-invoices-empty")).toContainText("No invoice matches your search.");
  await expect(dialog.getByTestId("client-invoices-pager")).toHaveCount(0);

  // Limpiar la búsqueda y filtrar por «Anulado»: ninguna anulada; «Todos» vuelve a las 11.
  await dialog.getByTestId("client-invoices-search").fill("");
  await dialog.getByTestId("client-invoices-search-submit").click();
  await expect(range).toHaveText("1–10 of 11");
  await dialog.getByTestId("client-invoices-state-VOIDED").click();
  await expect(dialog.getByTestId("client-invoices-empty")).toBeVisible();
  await dialog.getByTestId("client-invoices-state-all").click();
  await expect(range).toHaveText("1–10 of 11");

  // Cambiar las filas por página mantiene el filtro y vuelve a la página 1 (AC4).
  await dialog.getByTestId("client-invoices-state-APPROVED").click();
  await dialog.getByTestId("client-invoices-pager").getByRole("button", { name: "Next" }).click();
  await expect(range).toHaveText("11–11 of 11");
  await dialog.getByLabel("Rows per page:").selectOption("25");
  await expect(range).toHaveText("1–11 of 11");
  await expect(dialog.getByTestId("client-invoices-state-APPROVED")).toHaveAttribute("aria-pressed", "true");
});

test("AC5 · el pie de paginación queda a la vista al desplazar la lista", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  const dialog = await openWindow(page, "Invoices");
  await expect(dialog.getByTestId("client-invoices-pager-range")).toHaveText("1–10 of 11", { timeout: 20_000 });
  const pager = dialog.getByTestId("client-invoices-pager");
  await expect(pager).toBeInViewport();
  await dialog.getByTestId("client-invoice-item").first().scrollIntoViewIfNeeded();
  await expect(pager).toBeInViewport();
});

test("AC6 · en el celular la paginación cabe y los botones miden 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const dialog = await openWindow(page, "Appointments");
  await expect(dialog.getByTestId("client-appointments-pager-range")).toHaveText("1–10 of 11", { timeout: 20_000 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(1);
  const next = dialog.getByTestId("client-appointments-pager").getByRole("button", { name: "Next" });
  await next.scrollIntoViewIfNeeded();
  const box = (await next.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
});
