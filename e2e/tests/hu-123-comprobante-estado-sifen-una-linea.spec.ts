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

// HU-123 · Comprobante: el estado de SIFEN en UNA línea — «qué pasó» + «cómo está».
// Un comprobante que ya salió decía «Enviando a SIFEN…» con una ruedita girando. Ahora la línea
// dice «En cola» (firmado, todavía no salió) o «Enviado a SIFEN» y una pastilla suave con el estado:
// Pendiente · Aprobado · Rechazado. Nada gira.
//
// Same test-only /api/admin/sifen-test-support fabrication the other SIFEN specs use.

type Stage = "QUEUED" | "PENDING_VERIFICATION" | "APPROVED" | "REJECTED";

async function seedInvoice(request: APIRequestContext, stage: Stage) {
  const token = await loginAsDemoApi(request);
  const seed = await seedCategoryServiceProfessional(request, token);
  const client = await seedClient(request, token, `E2E HU123 ${stage} ${Date.now()}`);
  const invoice = await apiPostJson<{ id: number }>(request, token, "/api/invoices", {
    clientId: client.id,
    clientDisplayName: client.fullName,
    clientRucOverride: null,
    clientIdentityDocumentOverride: null,
    lines: [{ serviceId: seed.serviceId, description: seed.serviceFullName, quantity: 1, unitPrice: 50000 }],
    payments: [{ method: "CASH", amount: 50000 }],
  });
  const path = stage === "APPROVED" ? "prepare-as-approved" : `prepare-with-status/${stage}`;
  const prep = await request.post(`${apiBaseUrl()}/api/admin/sifen-test-support/invoices/${invoice.id}/${path}`);
  expect(prep.ok(), await prep.text()).toBeTruthy();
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

test.describe("HU-123 · Estado de SIFEN en una línea", () => {
  test.beforeEach(async ({ request }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
  });

  test("AC-01 firmado pero todavía no salió: «In queue» + pastilla «Pending», sin ruedita", async ({ page, request }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "QUEUED");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    const line = dialog.getByTestId("invoice-status-line");
    await expect(line).toHaveAttribute("data-invoice-state", "processing");
    await expect(line).toHaveAttribute("data-sifen-stage", "queued");
    await expect(line.getByTestId("invoice-status-line-text")).toHaveText("In queue");
    await expect(line.getByTestId("invoice-status-line-pill")).toHaveText("Pending");
    await expect(line.getByTestId("invoice-status-line-pill")).toHaveAttribute("data-status-tone", "warning");
    // Nothing spins and there is no «Sending…» any more.
    await expect(line.locator(".animate-spin")).toHaveCount(0);
    await expect(line.locator("svg")).toHaveCount(0);
    await expect(dialog.getByText(/Sending to SIFEN/)).toHaveCount(0);
  });

  test("AC-02 ya salió y SIFEN no respondió: «Sent to SIFEN» + «Pending» (el caso de la captura), todo en una línea", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "PENDING_VERIFICATION");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    const line = dialog.getByTestId("invoice-status-line");
    await expect(line).toHaveAttribute("data-invoice-state", "processing");
    await expect(line).toHaveAttribute("data-sifen-stage", "sent");
    const text = line.getByTestId("invoice-status-line-text");
    const pill = line.getByTestId("invoice-status-line-pill");
    await expect(text).toHaveText("Sent to SIFEN");
    await expect(pill).toHaveText("Pending");
    await expect(line.locator(".animate-spin")).toHaveCount(0);

    // One line: text and pill share the same row (their centres are within a few px).
    const t = (await text.boundingBox())!;
    const p = (await pill.boundingBox())!;
    expect(Math.abs(t.y + t.height / 2 - (p.y + p.height / 2))).toBeLessThan(6);
    expect(p.x).toBeGreaterThan(t.x + t.width - 1);
    // Still in the header, above the items.
    const itemsBox = (await dialog.getByRole("heading", { name: "Items" }).boundingBox())!;
    expect(p.y).toBeLessThan(itemsBox.y);
    // The legal note stays while SIFEN has not approved.
    await expect(dialog.getByTestId("sifen-kude-pending-validation-note")).toBeVisible();
  });

  test("AC-03 cuando SIFEN aprueba: «Sent to SIFEN» + pastilla verde «Approved» y desaparece la nota de pendiente", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "APPROVED");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    const line = dialog.getByTestId("invoice-status-line");
    await expect(line).toHaveAttribute("data-invoice-state", "issued");
    await expect(line.getByTestId("invoice-status-line-text")).toHaveText("Sent to SIFEN");
    await expect(line.getByTestId("invoice-status-line-pill")).toHaveText("Approved");
    await expect(line.getByTestId("invoice-status-line-pill")).toHaveAttribute("data-status-tone", "success");
    await expect(dialog.getByTestId("sifen-kude-pending-validation-note")).toHaveCount(0);
  });

  test("AC-04 cuando SIFEN rechaza: «Sent to SIFEN» + pastilla roja «Rejected»; la acción de corregir sigue a la vista", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "REJECTED");
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    const line = dialog.getByTestId("invoice-status-line");
    await expect(line).toHaveAttribute("data-invoice-state", "attention");
    await expect(line.getByTestId("invoice-status-line-text")).toHaveText("Sent to SIFEN");
    await expect(line.getByTestId("invoice-status-line-pill")).toHaveText("Rejected");
    await expect(line.getByTestId("invoice-status-line-pill")).toHaveAttribute("data-status-tone", "danger");
    await expect(dialog.getByTestId("sifen-tab-correct-resend")).toBeVisible();
  });

  test("AC-05 en el celular (360 px) la línea cabe en la pantalla, sin desplazamiento horizontal", async ({ page, request }) => {
    test.setTimeout(90_000);
    const client = await seedInvoice(request, "PENDING_VERIFICATION");
    await page.setViewportSize({ width: 360, height: 740 });
    await loginAsDemo(page);
    const dialog = await openDetail(page, client.fullName);

    const pill = dialog.getByTestId("invoice-status-line-pill");
    await expect(pill).toBeVisible();
    const box = (await pill.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
