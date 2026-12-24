import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  apiBaseUrl,
  apiPostJson,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { goToInvoiceHistory, searchInvoiceHistory } from "../fixtures/billing";

// HU-126 · Detalle de comprobante: las opciones de «Más acciones» se abren en una hoja.
// HU-143 reemplazó la hoja con la lista por el menú «Más acciones ▾» (lo cubre hu-143-…); lo que sigue
// valiendo de HU-126 es la hoja de cada opción: el velo cubre todo el diálogo, borde incluido; el título y
// la ✕ van en una sola fila; el contenido no lleva una segunda caja ni el título repetido; se cierra con ✕,
// con el velo y con Escape; y en el celular entra en la pantalla.

type Kind = "none" | "approved";

async function seedInvoice(request: APIRequestContext, kind: Kind) {
  const token = await loginAsDemoApi(request);
  const seed = await seedCategoryServiceProfessional(request, token);
  const client = await seedClient(request, token, `E2E HU126 ${kind} ${Date.now()}`);
  const invoice = await apiPostJson<{ id: number }>(request, token, "/api/invoices", {
    clientId: client.id,
    clientDisplayName: client.fullName,
    clientRucOverride: null,
    clientIdentityDocumentOverride: null,
    lines: [{ serviceId: seed.serviceId, description: seed.serviceFullName, quantity: 1, unitPrice: 50000 }],
    payments: [{ method: "CASH", amount: 50000 }],
  });
  if (kind === "approved") {
    const prep = await request.post(`${apiBaseUrl()}/api/admin/sifen-test-support/invoices/${invoice.id}/prepare-as-approved`);
    expect(prep.ok(), await prep.text()).toBeTruthy();
  }
  return client;
}

async function openDetail(page: Page, clientName: string) {
  await page.goto("/app/billing");
  await goToInvoiceHistory(page);
  await searchInvoiceHistory(page, clientName);
  const row = page.locator('[data-testid^="invoice-history-row-"]').filter({ hasText: clientName }).filter({ visible: true });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.click();
  const dialog = page.getByRole("dialog").last();
  await expect(dialog.getByTestId("invoice-detail-view")).toBeVisible();
  return dialog;
}

async function pick(page: Page, dialog: ReturnType<Page["getByRole"]>, testId: string) {
  await dialog.getByTestId("invoice-more-actions-button").click();
  // The menu is a floating panel in a portal, outside the dialog.
  await page.getByTestId(testId).click();
}

test.describe("HU-126 · Comprobante: la hoja de cada opción de «Más acciones»", () => {
  test.beforeEach(async ({ request }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
  });

  test("AC-02 el velo oscurece todo el diálogo, borde incluido, y la hoja sube desde abajo sin pasar del 85 %", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await pick(page, dialog, "invoice-menu-technical-detail");
    const sheet = dialog.getByTestId("invoice-panel-tech");
    await expect(sheet).toBeVisible();

    const d = (await dialog.boundingBox())!;
    const scrim = (await dialog.getByTestId("invoice-panel-scrim").boundingBox())!;
    // The border box of the dialog is inside the scrim: the 1 px rim is dimmed too.
    expect(scrim.x).toBeLessThanOrEqual(d.x + 0.5);
    expect(scrim.y).toBeLessThanOrEqual(d.y + 0.5);
    expect(scrim.x + scrim.width).toBeGreaterThanOrEqual(d.x + d.width - 0.5);
    expect(scrim.y + scrim.height).toBeGreaterThanOrEqual(d.y + d.height - 0.5);

    const s = (await sheet.boundingBox())!;
    expect(s.height).toBeLessThanOrEqual(d.height * 0.86 + 2);
    // Rises from the bottom of the dialog.
    expect(Math.abs(s.y + s.height - (d.y + d.height))).toBeLessThan(3);
  });

  test("AC-03 la hoja de la opción lleva el título y la ✕ en una sola fila (HU-143: ya sin «‹ Más acciones»)", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await pick(page, dialog, "invoice-menu-technical-detail");
    const sheet = dialog.getByTestId("invoice-panel-tech");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("invoice-panel-title")).toHaveText("Technical detail");
    await expect(sheet.getByTestId("invoice-detail-technical")).toBeVisible();
    const title = (await sheet.getByTestId("invoice-panel-title").boundingBox())!;
    const close = (await sheet.getByTestId("invoice-panel-close-tech").boundingBox())!;
    expect(Math.abs(title.y + title.height / 2 - (close.y + close.height / 2))).toBeLessThan(12);
    expect(title.x).toBeLessThan(close.x);
    await expect(sheet.getByTestId("invoice-panel-back")).toHaveCount(0);
  });

  test("AC-04 el contenido de la opción no lleva una segunda caja ni el título repetido (Anular: motivo, Volver y Anular en la misma hoja)", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await pick(page, dialog, "invoice-menu-void");
    const sheet = dialog.getByTestId("invoice-panel-void");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("invoice-panel-title")).toHaveText("Void invoice");
    await expect(sheet.locator("#void-reason")).toBeVisible();

    // No frame inside the frame…
    const form = sheet.locator("form").first();
    await expect(form).toHaveCSS("border-top-width", "0px");
    await expect(form).toHaveCSS("padding-top", "0px");
    // …and the title is said once: the heading inside the form is for assistive tech only.
    const inner = form.getByRole("heading", { name: "Void invoice" });
    await expect(inner).toHaveClass(/sr-only/);
    const innerBox = (await inner.boundingBox())!;
    expect(innerBox.width).toBeLessThanOrEqual(2);
    expect(innerBox.height).toBeLessThanOrEqual(2);
  });

  test("AC-05 la hoja de la opción se cierra con ✕, con el velo y con Escape (cierra solo la hoja: el comprobante sigue abierto)", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    // ✕
    await pick(page, dialog, "invoice-menu-void");
    await dialog.getByTestId("invoice-panel-close-void").click();
    await expect(dialog.getByTestId("invoice-panel-void")).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-panel-scrim")).toHaveCount(0);

    // The scrim
    await pick(page, dialog, "invoice-menu-technical-detail");
    await dialog.getByTestId("invoice-panel-scrim").click({ position: { x: 5, y: 5 } });
    await expect(dialog.getByTestId("invoice-panel-tech")).toHaveCount(0);

    // Escape
    await pick(page, dialog, "invoice-menu-technical-detail");
    await expect(dialog.getByTestId("invoice-panel-tech")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog.getByTestId("invoice-panel-tech")).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-detail-view")).toBeVisible();
  });

  test("AC-06 en un comprobante enviado a SIFEN, «Cancelar en SIFEN» abre su opción en la hoja, sin caja interior", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "approved");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await pick(page, dialog, "invoice-menu-cancel-sifen");
    const sheet = dialog.getByTestId("invoice-panel-cancel");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("invoice-panel-title")).toHaveText("Cancel with SIFEN");
    const section = sheet.getByTestId("sifen-tab-cancel");
    await expect(section).toBeVisible();
    await expect(section).toHaveCSS("border-top-width", "0px");
  });

  test("AC-07 en el celular la hoja de la opción entra en la pantalla y su contenido se desplaza dentro de ella", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 700 });
    const client = await seedInvoice(request, "approved");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await pick(page, dialog, "invoice-menu-technical-detail");
    const tech = dialog.getByTestId("invoice-panel-tech");
    await expect(tech).toBeVisible();
    const tbox = (await tech.boundingBox())!;
    expect(tbox.y).toBeGreaterThanOrEqual(0);
    expect(tbox.y + tbox.height).toBeLessThanOrEqual(700);
  });
});
