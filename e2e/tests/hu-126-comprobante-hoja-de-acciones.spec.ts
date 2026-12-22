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

// HU-126 · Detalle de comprobante: «Más acciones» como una sola hoja.
// «⋯» abre una hoja con la lista de opciones (icono, nombre y una línea que explica cada una); al
// elegir una, la MISMA hoja pasa a esa opción (título y ✕ en una fila, «‹ Más acciones» para volver).
// El velo cubre todo el diálogo, borde incluido, y el contenido ya no lleva una segunda caja con el
// título repetido.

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

test.describe("HU-126 · Comprobante: «Más acciones» en una sola hoja", () => {
  test.beforeEach(async ({ request }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
  });

  test("AC-01 «⋯» abre la hoja «More actions» con cada opción en una fila: icono, nombre y una línea que la explica; la acción peligrosa va al final, en rojo, tras un separador", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await dialog.getByTestId("invoice-more-actions-button").click();
    const sheet = dialog.getByTestId("invoice-panel-menu");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("invoice-panel-title")).toHaveText("More actions");
    // No floating menu any more: the list lives in the sheet, inside the one dialog.
    await expect(page.getByRole("dialog")).toHaveCount(1);
    const list = sheet.getByTestId("invoice-more-actions-menu");
    await expect(list).toHaveAttribute("role", "menu");

    const items = list.getByRole("menuitem");
    await expect(items.first()).toBeVisible();
    const count = await items.count();
    expect(count).toBeGreaterThanOrEqual(2);
    // Every option has an icon, a name and a one-line explanation.
    for (let i = 0; i < count; i++) {
      const item = items.nth(i);
      await expect(item.locator("svg")).toHaveCount(1);
      const box = (await item.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await expect(dialog.getByTestId("invoice-menu-technical-detail")).toContainText("Technical detail");
    await expect(dialog.getByTestId("invoice-menu-technical-detail")).toContainText("CDC, protocol and SIFEN response");
    await expect(dialog.getByTestId("invoice-menu-void")).toContainText("Leaves the invoice without effect");

    // The dangerous one is last, red, after a separator.
    await expect(items.last()).toHaveAttribute("data-testid", "invoice-menu-void");
    await expect(list.getByRole("separator")).toHaveCount(1);
    await expect(dialog.getByTestId("invoice-menu-void").locator("span").nth(1).locator("span").first()).toHaveClass(/text-danger/);
  });

  test("AC-02 el velo oscurece todo el diálogo, borde incluido, y la hoja sube hasta cubrir al menos 26 rem (o todo el diálogo si es más bajo)", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await dialog.getByTestId("invoice-more-actions-button").click();
    const sheet = dialog.getByTestId("invoice-panel-menu");
    await expect(sheet).toBeVisible();

    const d = (await dialog.boundingBox())!;
    const scrim = (await dialog.getByTestId("invoice-panel-scrim").boundingBox())!;
    // The border box of the dialog is inside the scrim: the 1 px rim is dimmed too.
    expect(scrim.x).toBeLessThanOrEqual(d.x + 0.5);
    expect(scrim.y).toBeLessThanOrEqual(d.y + 0.5);
    expect(scrim.x + scrim.width).toBeGreaterThanOrEqual(d.x + d.width - 0.5);
    expect(scrim.y + scrim.height).toBeGreaterThanOrEqual(d.y + d.height - 0.5);

    const s = (await sheet.boundingBox())!;
    expect(s.height).toBeGreaterThanOrEqual(Math.min(d.height, 416) - 2);
    expect(s.height).toBeLessThanOrEqual(d.height * 0.86 + 2);
    // Rises from the bottom of the dialog.
    expect(Math.abs(s.y + s.height - (d.y + d.height))).toBeLessThan(3);
  });

  test("AC-03 elegir una opción cambia la misma hoja: título y ✕ en una sola fila, «‹ More actions» vuelve a la lista", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await dialog.getByTestId("invoice-more-actions-button").click();
    await dialog.getByTestId("invoice-menu-technical-detail").click();

    // One sheet at a time: the list is gone, the option's sheet is there.
    await expect(dialog.getByTestId("invoice-panel-menu")).toHaveCount(0);
    const sheet = dialog.getByTestId("invoice-panel-tech");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("invoice-panel-title")).toHaveText("Technical detail");
    await expect(sheet.getByTestId("invoice-detail-technical")).toBeVisible();
    // Title, back link and ✕ share one row.
    const title = (await sheet.getByTestId("invoice-panel-title").boundingBox())!;
    const back = (await sheet.getByTestId("invoice-panel-back").boundingBox())!;
    const close = (await sheet.getByTestId("invoice-panel-close-tech").boundingBox())!;
    expect(Math.abs(title.y + title.height / 2 - (close.y + close.height / 2))).toBeLessThan(12);
    expect(Math.abs(back.y + back.height / 2 - (close.y + close.height / 2))).toBeLessThan(12);
    await expect(sheet.getByTestId("invoice-panel-back")).toContainText("More actions");
    expect(back.x).toBeLessThan(title.x);
    expect(title.x).toBeLessThan(close.x);

    // Back to the list, same dialog, nothing lost.
    await sheet.getByTestId("invoice-panel-back").click();
    await expect(dialog.getByTestId("invoice-panel-tech")).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-panel-menu")).toBeVisible();
    await expect(dialog.getByTestId("invoice-more-actions-menu")).toBeVisible();
    await expect(dialog.getByTestId("invoice-detail-view")).toBeVisible();
  });

  test("AC-04 el contenido de la opción no lleva una segunda caja ni el título repetido (Anular: motivo, Volver y Anular en la misma hoja)", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await dialog.getByTestId("invoice-more-actions-button").click();
    await dialog.getByTestId("invoice-menu-void").click();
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

  test("AC-05 cualquier opción se cierra con ✕, con el velo y con Escape (cierra solo la hoja: el comprobante sigue abierto)", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    // ✕ on the list
    await dialog.getByTestId("invoice-more-actions-button").click();
    await dialog.getByTestId("invoice-panel-close-menu").click();
    await expect(dialog.getByTestId("invoice-panel-menu")).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-panel-scrim")).toHaveCount(0);

    // ✕ on an option closes the whole sheet (it does not go back to the list)
    await dialog.getByTestId("invoice-more-actions-button").click();
    await dialog.getByTestId("invoice-menu-void").click();
    await dialog.getByTestId("invoice-panel-close-void").click();
    await expect(dialog.getByTestId("invoice-panel-void")).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-panel-menu")).toHaveCount(0);

    // The scrim
    await dialog.getByTestId("invoice-more-actions-button").click();
    await dialog.getByTestId("invoice-menu-technical-detail").click();
    await dialog.getByTestId("invoice-panel-scrim").click({ position: { x: 5, y: 5 } });
    await expect(dialog.getByTestId("invoice-panel-tech")).toHaveCount(0);

    // Escape
    await dialog.getByTestId("invoice-more-actions-button").click();
    await expect(dialog.getByTestId("invoice-panel-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog.getByTestId("invoice-panel-menu")).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-detail-view")).toBeVisible();
  });

  test("AC-06 en un comprobante enviado a SIFEN, «Cancelar en SIFEN» queda al final en rojo y abre su opción en la misma hoja, sin caja interior", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "approved");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await dialog.getByTestId("invoice-more-actions-button").click();
    const items = dialog.getByTestId("invoice-more-actions-menu").getByRole("menuitem");
    await expect(items.last()).toHaveAttribute("data-testid", "invoice-menu-cancel-sifen");
    await expect(dialog.getByTestId("invoice-menu-cancel-sifen")).toContainText("Cancelled in SIFEN, no longer valid");

    await dialog.getByTestId("invoice-menu-cancel-sifen").click();
    const sheet = dialog.getByTestId("invoice-panel-cancel");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("invoice-panel-title")).toHaveText("Cancel with SIFEN");
    const section = sheet.getByTestId("sifen-tab-cancel");
    await expect(section).toBeVisible();
    await expect(section).toHaveCSS("border-top-width", "0px");
  });

  test("AC-07 en el celular la hoja entra en la pantalla, las opciones miden al menos 44 px y el contenido se desplaza dentro de la hoja", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 700 });
    const client = await seedInvoice(request, "approved");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await dialog.getByTestId("invoice-more-actions-button").click();
    const sheet = dialog.getByTestId("invoice-panel-menu");
    await expect(sheet).toBeVisible();
    const box = (await sheet.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(700);
    for (const item of await sheet.getByRole("menuitem").all()) {
      expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await dialog.getByTestId("invoice-menu-technical-detail").click();
    const tech = dialog.getByTestId("invoice-panel-tech");
    await expect(tech).toBeVisible();
    const tbox = (await tech.boundingBox())!;
    expect(tbox.y).toBeGreaterThanOrEqual(0);
    expect(tbox.y + tbox.height).toBeLessThanOrEqual(700);
  });
});
