import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  API_BASE,
  authHeaders,
  createAppointmentApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  tomorrowLocalIso,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";

/**
 * HU-137 · El detalle del cliente se abre en una ventana
 * (requirements/user_stories/HU-137-cliente-en-ventana.md).
 */
test.describe.configure({ mode: "serial" });

async function newClient(request: APIRequestContext, label: string) {
  const token = await loginAsDemoApi(request);
  const name = `E2E137 ${label} ${Date.now()}`;
  const c = await seedClient(request, token, name, `098${String(Date.now()).slice(-7)}`);
  return { id: c.id, name, token };
}

async function openFromList(page: Page, c: { id: number; name: string }) {
  await page.goto("/app/clients");
  await page.getByPlaceholder(/Search by name/i).fill(c.name);
  const row = page.getByTestId(`client-row-${c.id}`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.click();
  await expect(page.getByRole("dialog", { name: new RegExp(c.name, "i") })).toBeVisible();
}

test("AC1 · tocar un cliente abre una ventana encima de la lista, que sigue ahí", async ({ page, request }) => {
  const c = await newClient(request, "Abrir");
  await loginAsDemo(page);
  await openFromList(page, c);
  await expect(page).toHaveURL(new RegExp(`/app/clients\\?cliente=${c.id}$`));
  // La lista, el filtro y la búsqueda de atrás no cambiaron.
  await expect(page.getByTestId(`client-row-${c.id}`)).toBeAttached();
  await expect(page.getByPlaceholder(/Search by name/i)).toHaveValue(c.name);
});

test("AC2 · título, encabezado, pestañas y botones fijos solo en «Datos»", async ({ page, request }) => {
  const c = await newClient(request, "Contenido");
  await loginAsDemo(page);
  await openFromList(page, c);
  const dialog = page.getByRole("dialog", { name: new RegExp(c.name, "i") });
  await expect(dialog.getByTestId("client-active-switch")).toBeAttached();
  await expect(dialog.getByTestId("client-header-facts")).toContainText("visits");
  await expect(dialog.getByRole("tab")).toHaveText(["Details", "Appointments", "Invoices", "Technical sheet", "✦ History"]);
  await expect(dialog.getByTestId("client-edit-cancel")).toBeVisible();
  await expect(dialog.getByTestId("client-edit-save")).toBeVisible();

  await dialog.getByRole("tab", { name: "Appointments" }).click();
  await expect(dialog.getByTestId("client-edit-save")).toHaveCount(0);
  await expect(dialog.getByRole("tab", { name: "Appointments" })).toBeInViewport();
});

test("AC3 · guardar cierra la ventana y avisa sobre la lista", async ({ page, request }) => {
  const c = await newClient(request, "Guardar");
  await loginAsDemo(page);
  await openFromList(page, c);
  await page.locator("#detail-phone").fill(`097${String(Date.now()).slice(-7)}`);
  await page.getByTestId("client-edit-save").click();
  await expect(page.getByRole("dialog", { name: new RegExp(c.name, "i") })).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/clients\/?$/);
  await expect(page.getByTestId("clients-toast")).toContainText("Client updated successfully.");
  await expect(page.getByTestId(`client-row-${c.id}`)).toBeVisible();
});

test("AC4 · × y Escape cierran; con cambios sin guardar pregunta antes", async ({ page, request }) => {
  const c = await newClient(request, "Cerrar");
  await loginAsDemo(page);
  await openFromList(page, c);
  const dialog = page.getByRole("dialog", { name: new RegExp(c.name, "i") });

  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/clients\/?$/);

  await page.getByTestId(`client-row-${c.id}`).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByTestId(`client-row-${c.id}`).click();
  await page.locator("#detail-phone").fill("0981123456");
  await page.keyboard.press("Escape");
  const ask = page.getByRole("dialog", { name: "Discard the changes?" });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.locator("#detail-phone")).toHaveValue("(0981) 123-456");
  await page.getByTestId("client-edit-cancel").click();
  await page.getByRole("button", { name: "Discard and close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/clients\/?$/);
});

test("AC5 · desactivar pide confirmar, cierra y deja la fila inactiva; activar es directo", async ({ page, request }) => {
  const c = await newClient(request, "Activo");
  await loginAsDemo(page);
  await openFromList(page, c);
  await page.getByTestId("client-active-switch").dispatchEvent("click");
  const confirm = page.getByRole("dialog", { name: "Deactivate client" });
  await confirm.getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByRole("dialog", { name: new RegExp(c.name, "i") })).toHaveCount(0);
  await expect(page.getByTestId("clients-toast")).toContainText("Client deactivated successfully.");
  await expect(page.getByTestId(`client-row-${c.id}`)).toHaveAttribute("data-active", "false");

  await page.getByTestId(`client-row-${c.id}`).click();
  await expect(page.getByTestId("client-active-label")).toHaveText("Inactive");
  await page.getByTestId("client-active-switch").dispatchEvent("click");
  await expect(page.getByTestId("clients-toast")).toContainText("Client activated successfully.");
  await expect(page.getByTestId(`client-row-${c.id}`)).toHaveAttribute("data-active", "true");
});

test("AC1 · en Inactivos y en el resumen de Reportes la ventana se abre sobre esa misma pantalla", async ({ page, request }) => {
  const token = await loginAsDemoApi(request);
  const salon = await seedCategoryServiceProfessional(request, token);
  const name = `E2E137 Inactivo ${Date.now()}`;
  const c = await seedClient(request, token, name, `098${String(Date.now()).slice(-7)}`);
  const appt = await createAppointmentApi(request, token, {
    clientId: c.id,
    professionalId: salon.professionalId,
    serviceId: salon.serviceId,
    startAt: tomorrowLocalIso(10, 0),
  });
  const done = await request.post(`${API_BASE}/api/admin/appointment-test-support/${appt.id}/backdate-and-complete/120`, {
    headers: authHeaders(token),
  });
  expect(done.ok(), await done.text()).toBeTruthy();

  await loginAsDemo(page);
  await page.goto("/app/inactive-clients");
  const row = page.getByTestId("inactive-clients-row").filter({ hasText: name.toUpperCase() });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/app/inactive-clients\\?cliente=${c.id}$`));
  const dialog = page.getByRole("dialog", { name: new RegExp(name, "i") });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL(/\/app\/inactive-clients$/);

  await page.goto("/app/dashboards");
  const widgetRow = page.getByTestId("summary-inactive-client-row").filter({ hasText: name.toUpperCase() });
  await expect(widgetRow).toBeVisible({ timeout: 20_000 });
  await widgetRow.click();
  await expect(page).toHaveURL(new RegExp(`/app/dashboards\\?cliente=${c.id}$`));
  await expect(page.getByRole("dialog", { name: new RegExp(name, "i") })).toBeVisible();
});

test("AC6 · la dirección vieja abre la lista con la ventana; «Atrás» y la × vuelven a la pantalla", async ({ page, request }) => {
  const c = await newClient(request, "Direccion");
  await loginAsDemo(page);
  await page.goto(`/app/clients/${c.id}?tab=invoices`);
  await expect(page).toHaveURL(new RegExp(`/app/clients\\?cliente=${c.id}&tab=invoices$`));
  const dialog = page.getByRole("dialog", { name: new RegExp(c.name, "i") });
  await expect(dialog.getByRole("tab", { name: "Invoices" })).toHaveAttribute("aria-selected", "true");

  // Abierta desde la lista: las pestañas suman «Atrás», y la × deshace todo lo que sumó la ventana.
  await page.goto("/app/clients");
  await page.getByPlaceholder(/Search by name/i).fill(c.name);
  await page.getByTestId(`client-row-${c.id}`).click();
  await dialog.getByRole("tab", { name: "Appointments" }).click();
  await dialog.getByRole("tab", { name: "Invoices" }).click();
  await page.goBack();
  await expect(dialog.getByRole("tab", { name: "Appointments" })).toHaveAttribute("aria-selected", "true");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/clients\/?$/);
  await page.goBack(); // no vuelve a abrir la ventana
  await expect(page.getByRole("dialog", { name: new RegExp(c.name, "i") })).toHaveCount(0);
});

test("AC7 · en el celular la ventana entra en la pantalla, sin scroll de lado y con botones de 44 px", async ({ page, request }) => {
  const c = await newClient(request, "Celular");
  await loginAsDemo(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await openFromList(page, c);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(1);
  const box = await page.getByTestId("client-edit-save").boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  const dlg = await page.getByRole("dialog", { name: new RegExp(c.name, "i") }).boundingBox();
  expect(dlg!.x).toBeGreaterThanOrEqual(0);
  expect(dlg!.x + dlg!.width).toBeLessThanOrEqual(375);
});
