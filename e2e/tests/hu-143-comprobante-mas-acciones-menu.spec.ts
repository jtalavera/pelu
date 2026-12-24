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

/**
 * HU-143 · Detalle de comprobante: botón «Más acciones ▾» con menú pegado
 * (requirements/user_stories/HU-143-comprobante-mas-acciones-menu.md).
 */
test.describe.configure({ mode: "serial" });

async function seedInvoice(request: APIRequestContext, approved: boolean) {
  const token = await loginAsDemoApi(request);
  const seed = await seedCategoryServiceProfessional(request, token);
  const client = await seedClient(request, token, `E2E HU143 ${Date.now()}`);
  const invoice = await apiPostJson<{ id: number }>(request, token, "/api/invoices", {
    clientId: client.id,
    clientDisplayName: client.fullName,
    clientRucOverride: null,
    clientIdentityDocumentOverride: null,
    lines: [{ serviceId: seed.serviceId, description: seed.serviceFullName, quantity: 1, unitPrice: 50000 }],
    payments: [{ method: "CASH", amount: 50000 }],
  });
  if (approved) {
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

test.describe("HU-143 · Comprobante: botón «Más acciones ▾»", () => {
  test.beforeEach(async ({ request }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
  });

  test("AC1 · el botón dice «More actions», mide 44 px como «Close» y queda al final de la fila", async ({ page, request }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, false);
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    const more = dialog.getByTestId("invoice-more-actions-button");
    await expect(more).toContainText("More actions");
    await expect(more).not.toHaveText("⋯");
    await expect(more.locator("svg")).toHaveCount(1); // the chevron
    await expect(more).toHaveAttribute("aria-haspopup", "menu");
    const close = dialog.getByRole("button", { name: /^Close/ }).last();
    const [m, c] = await Promise.all([more.boundingBox(), close.boundingBox()]);
    expect(Math.round(m!.height)).toBe(44);
    expect(Math.abs(m!.y - c!.y)).toBeLessThan(3);
    expect(c!.x).toBeLessThan(m!.x);
    const dlg = (await dialog.boundingBox())!;
    expect(m!.x + m!.width).toBeGreaterThan(dlg.x + dlg.width - 40);
  });

  test("AC2 · el menú se abre pegado al botón, sin velo; cada opción lleva icono, nombre y una línea; lo peligroso va al final, en rojo, tras un separador", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, false);
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    const more = dialog.getByTestId("invoice-more-actions-button");
    await more.click();
    const menu = page.getByTestId("invoice-more-actions-menu");
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute("role", "menu");
    // No scrim, no sheet, nothing else on top: the invoice stays fully visible.
    await expect(dialog.getByTestId("invoice-panel-scrim")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(1);

    // Anchored to the button: its right edge lines up with the button's and it sits right above it.
    const mb = (await menu.boundingBox())!;
    const bb = (await more.boundingBox())!;
    expect(Math.abs(mb.x + mb.width - (bb.x + bb.width))).toBeLessThan(24);
    expect(mb.y + mb.height).toBeLessThanOrEqual(bb.y + 4);
    expect(bb.y - (mb.y + mb.height)).toBeLessThan(40);

    const items = menu.getByRole("menuitem");
    const count = await items.count();
    expect(count).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < count; i++) {
      const item = items.nth(i);
      await expect(item.locator("svg")).toHaveCount(1);
      expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByTestId("invoice-menu-technical-detail")).toContainText("Technical detail");
    await expect(page.getByTestId("invoice-menu-technical-detail")).toContainText("CDC, protocol and SIFEN response");
    await expect(page.getByTestId("invoice-menu-void")).toContainText("Leaves the invoice without effect");
    // The dangerous one is last, red, after a separator.
    await expect(items.last()).toHaveAttribute("data-testid", "invoice-menu-void");
    await expect(menu.getByRole("separator")).toHaveCount(1);
    await expect(page.getByTestId("invoice-menu-void")).toHaveClass(/text-danger/);
  });

  test("AC2 · en un comprobante enviado a SIFEN, «Cancel with SIFEN» es lo último, en rojo", async ({ page, request }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, true);
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await dialog.getByTestId("invoice-more-actions-button").click();
    const items = page.getByTestId("invoice-more-actions-menu").getByRole("menuitem");
    await expect(items.last()).toHaveAttribute("data-testid", "invoice-menu-cancel-sifen");
    await expect(page.getByTestId("invoice-menu-cancel-sifen")).toHaveClass(/text-danger/);
    await expect(page.getByTestId("invoice-menu-cancel-sifen")).toContainText("Cancelled in SIFEN, no longer valid");
  });

  test("AC3 · elegir una opción cierra el menú y abre su hoja con el título y la ✕ (sin «‹ More actions»)", async ({ page, request }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, false);
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await dialog.getByTestId("invoice-more-actions-button").click();
    await page.getByTestId("invoice-menu-technical-detail").click();
    await expect(page.getByTestId("invoice-more-actions-menu")).toHaveCount(0);
    const sheet = dialog.getByTestId("invoice-panel-tech");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("invoice-panel-title")).toHaveText("Technical detail");
    await expect(sheet.getByTestId("invoice-panel-close-tech")).toBeVisible();
    await expect(sheet.getByTestId("invoice-panel-back")).toHaveCount(0);

    await sheet.getByTestId("invoice-panel-close-tech").click();
    await expect(dialog.getByTestId("invoice-panel-tech")).toHaveCount(0);
    // The menu is one tap away again.
    await dialog.getByTestId("invoice-more-actions-button").click();
    await expect(page.getByTestId("invoice-more-actions-menu")).toBeVisible();
  });

  test("AC4 · Escape, tocar fuera o tocar otra vez el botón cierran el menú; ↑ ↓ mueven entre opciones", async ({ page, request }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, false);
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);
    const more = dialog.getByTestId("invoice-more-actions-button");
    const menu = page.getByTestId("invoice-more-actions-menu");

    // Escape closes only the menu: the invoice stays open.
    await more.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-detail-view")).toBeVisible();

    // Tap outside
    await more.click();
    await expect(menu).toBeVisible();
    await dialog.getByTestId("invoice-detail-view").click({ position: { x: 20, y: 20 } });
    await expect(menu).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-detail-view")).toBeVisible();

    // Tap the button again
    await more.click();
    await expect(menu).toBeVisible();
    await more.click();
    await expect(menu).toHaveCount(0);

    // ↑ ↓ move between options (focus starts on the first one)
    await more.click();
    const items = menu.getByRole("menuitem");
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(items.last()).toBeFocused();
  });

  test("AC5 · en el celular el menú entra en el ancho de la pantalla, sus opciones miden 44 px o más y no hay scroll de lado", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 700 });
    const client = await seedInvoice(request, true);
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await expect(dialog.getByTestId("invoice-more-actions-button")).toBeInViewport();
    await dialog.getByTestId("invoice-more-actions-button").click();
    const menu = page.getByTestId("invoice-more-actions-menu");
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y).toBeGreaterThanOrEqual(0);
    for (const item of await menu.getByRole("menuitem").all()) {
      expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
      .toBeLessThanOrEqual(1);
  });

  test("AC6 · en español dice «Más acciones» con sus explicaciones, y en tema oscuro el menú se ve sobre fondo oscuro", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, false);
    await loginAsDemo(page);
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await page.goto("/app/billing");
    await page.getByRole("group", { name: "Language" }).first().getByRole("button", { name: /^es$/i }).click();
    await goToInvoiceHistory(page);
    await searchInvoiceHistory(page, client.fullName);
    const row = page.locator('[data-testid^="invoice-history-row-"]').filter({ hasText: client.fullName }).filter({ visible: true });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.click();
    const dialog = page.getByRole("dialog").last();
    await expect(dialog.getByTestId("invoice-detail-view")).toBeVisible();

    const more = dialog.getByTestId("invoice-more-actions-button");
    await expect(more).toContainText("Más acciones");
    await more.click();
    const menu = page.getByTestId("invoice-more-actions-menu");
    await expect(menu).toBeVisible();
    await expect(page.getByTestId("invoice-menu-void")).toContainText("Deja el comprobante sin efecto");
    await expect(page.getByTestId("invoice-menu-technical-detail")).toContainText("CDC, protocolo y respuesta de SIFEN");
    // Dark theme: the menu's background is dark (not the light surface).
    const bg = await menu.evaluate((el) => getComputedStyle(el).backgroundColor);
    const [r, g, b] = bg.match(/\d+/g)!.map(Number);
    expect((r + g + b) / 3).toBeLessThan(100);
  });
});
