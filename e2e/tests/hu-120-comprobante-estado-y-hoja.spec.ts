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
import { closeInvoicePanel, goToInvoiceHistory, openInvoicePanel, searchInvoiceHistory } from "../fixtures/billing";

// HU-120 · Comprobante: «En proceso» y «Enviando a SIFEN» en un solo lugar (desde HU-121, una línea
// de texto suave en lugar de una tarjeta), y los paneles de «Compartir» / «⋯» como hoja sobre el comprobante (ya no debajo de los botones).
//
// Same test-only /api/admin/sifen-test-support fabrication the other SIFEN specs use to put an
// invoice into a known SIFEN status (only active in the e2e profile).

type SifenKind = "none" | "queued" | "approved";

async function seedInvoice(request: APIRequestContext, kind: SifenKind) {
  const token = await loginAsDemoApi(request);
  const seed = await seedCategoryServiceProfessional(request, token);
  const client = await seedClient(request, token, `E2E HU120 ${kind} ${Date.now()}`);
  const invoice = await apiPostJson<{ id: number }>(request, token, "/api/invoices", {
    clientId: client.id,
    clientDisplayName: client.fullName,
    clientRucOverride: null,
    clientIdentityDocumentOverride: null,
    lines: [{ serviceId: seed.serviceId, description: seed.serviceFullName, quantity: 1, unitPrice: 50000 }],
    payments: [{ method: "CASH", amount: 50000 }],
  });
  if (kind !== "none") {
    const path = kind === "queued" ? "prepare-with-status/QUEUED" : "prepare-as-approved";
    const prep = await request.post(`${apiBaseUrl()}/api/admin/sifen-test-support/invoices/${invoice.id}/${path}`);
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

test.describe("HU-120 · Comprobante: estado en un solo lugar y paneles como hoja", () => {
  test.beforeEach(async ({ request }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
  });

  test("AC-01 mientras SIFEN trabaja, el estado es una sola línea suave «In queue» + «Pending» (sin píldora, sin tarjeta, sin recuadro aparte) — HU-121", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "queued");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    const line = dialog.getByTestId("invoice-status-line");
    await expect(line).toBeVisible();
    await expect(line).toHaveAttribute("data-invoice-state", "processing");
    await expect(line.getByTestId("invoice-status-line-text")).toHaveText("In queue");
    await expect(line.getByTestId("invoice-status-line-pill")).toHaveText("Pending");
    // Said once: no pill, no card, no separate blue box.
    await expect(dialog.getByTestId("invoice-status-badge")).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-status-card")).toHaveCount(0);
    await expect(dialog.getByText("In progress", { exact: true })).toHaveCount(0);
    // It is plain text, not a box: no background of its own.
    await expect(line).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    // It sits under the date, i.e. in the header's left column, above the items.
    const lineBox = (await line.boundingBox())!;
    const itemsBox = (await dialog.getByRole("heading", { name: "Items" }).boundingBox())!;
    expect(lineBox.y).toBeLessThan(itemsBox.y);
  });

  test("AC-02 cuando SIFEN aprueba, la línea pasa a «Sent to SIFEN» + «Approved» (verde) y ya no hay nada «en proceso» — HU-121", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "approved");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    const line = dialog.getByTestId("invoice-status-line");
    await expect(line).toHaveAttribute("data-invoice-state", "issued");
    await expect(line.getByTestId("invoice-status-line-text")).toHaveText("Sent to SIFEN");
    await expect(line.getByTestId("invoice-status-line-pill")).toHaveText("Approved");
    await expect(dialog.getByTestId("sifen-kude-pending-validation-note")).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-status-badge")).toHaveCount(0);
  });

  test("AC-03 un comprobante que nunca fue a SIFEN mantiene la píldora de siempre (sin línea de SIFEN)", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await expect(dialog.getByTestId("invoice-status-line")).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-status-badge")).toHaveText("Approved");
  });

  test("AC-04 una opción del «⋯» se abre como hoja sobre el comprobante, dentro de la pantalla (celular), y se cierra con ✕, con el fondo y con Escape", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const client = await seedInvoice(request, "none");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    // Void is the option every issued invoice has.
    await openInvoicePanel(page, "void");
    const sheet = dialog.getByTestId("invoice-panel-void");
    await expect(sheet).toBeVisible();
    await expect(dialog.getByTestId("invoice-panel-scrim")).toBeVisible();
    // Still the one dialog (the sheet is not another dialog) and fully inside the viewport.
    await expect(page.getByRole("dialog")).toHaveCount(1);
    const box = (await sheet.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    // It rises from the bottom of the dialog, over the buttons.
    const dialogBox = (await dialog.boundingBox())!;
    expect(Math.abs(box.y + box.height - (dialogBox.y + dialogBox.height))).toBeLessThan(2);
    await expect(sheet.locator("#void-reason")).toBeVisible();

    // ✕
    await closeInvoicePanel(page, "void");
    await expect(dialog.getByTestId("invoice-panel-scrim")).toHaveCount(0);

    // The scrim
    await openInvoicePanel(page, "void");
    await dialog.getByTestId("invoice-panel-scrim").click({ position: { x: 5, y: 5 } });
    await expect(dialog.getByTestId("invoice-panel-void")).toHaveCount(0);

    // Escape closes only the sheet: the invoice stays open.
    await openInvoicePanel(page, "void");
    await page.keyboard.press("Escape");
    await expect(dialog.getByTestId("invoice-panel-void")).toHaveCount(0);
    await expect(dialog.getByTestId("invoice-detail-view")).toBeVisible();
  });

  test("AC-05 el detalle técnico también se abre como hoja y su contenido se desplaza dentro de ella", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 700 });
    const client = await seedInvoice(request, "approved");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    await openInvoicePanel(page, "tech");
    const sheet = dialog.getByTestId("invoice-panel-tech");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("invoice-detail-technical")).toBeVisible();
    const box = (await sheet.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(700);
    // The sheet takes at most 85 % of the dialog and scrolls inside itself.
    const dialogBox = (await dialog.boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(dialogBox.height * 0.86);
    await closeInvoicePanel(page, "tech");
  });
});
