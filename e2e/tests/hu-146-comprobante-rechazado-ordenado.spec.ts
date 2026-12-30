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
 * HU-146 · Comprobante rechazado por SIFEN: el detalle se lee ordenado.
 * requirements/user_stories/HU-146-comprobante-rechazado-ordenado.md
 *
 *  AC1  una sola caja: el motivo es una cita (barra roja, sin fondo propio)
 *  AC2  explicación a 14 px y motivo con el texto exacto de SIFEN
 *  AC3  «Corregir y reenviar» y «Anular comprobante» de 44 px; lado a lado en pantalla ancha, apilados en celular
 *  AC4  el formulario de anulación sigue el mismo tamaño y funciona
 *  AC5  el monto del encabezado: a la izquierda en celular, a la derecha en pantalla ancha
 *  AC6  tema oscuro y 360 px sin scroll de lado
 */
const REASON = "TEST - Dígito Verificador del RUC del receptor incorrecto";

async function seedRejected(request: APIRequestContext) {
  const token = await loginAsDemoApi(request);
  await ensureActiveFiscalStampForInvoices(request, token);
  await ensureCashSessionOpenApi(request, token);
  const seed = await seedCategoryServiceProfessional(request, token);
  const client = await seedClient(request, token, `E2E HU146 ${Date.now()}`);
  const invoice = await apiPostJson<{ id: number }>(request, token, "/api/invoices", {
    clientId: client.id,
    clientDisplayName: client.fullName,
    clientRucOverride: null,
    clientIdentityDocumentOverride: null,
    lines: [{ serviceId: seed.serviceId, description: seed.serviceFullName, quantity: 1, unitPrice: 350000 }],
    payments: [{ method: "CASH", amount: 350000 }],
  });
  const base = `${apiBaseUrl()}/api/admin/sifen-test-support/invoices/${invoice.id}`;
  const prep = await request.post(`${base}/prepare-with-status/REJECTED`);
  expect(prep.ok(), await prep.text()).toBeTruthy();
  const msg = await request.post(`${base}/set-submission-message?message=${encodeURIComponent(REASON)}`);
  expect(msg.ok(), await msg.text()).toBeTruthy();
  return client;
}

async function openDetail(page: Page, clientName: string) {
  await loginAsDemo(page);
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

test.describe("HU-146 · Comprobante rechazado ordenado", () => {
  test.setTimeout(120_000);

  test("AC1/AC2/AC3/AC5 · pantalla ancha: una caja con el motivo como cita, botones de 44 px lado a lado y el monto a la derecha", async ({ page, request }) => {
    const client = await seedRejected(request);
    await page.setViewportSize({ width: 1280, height: 900 });
    const dialog = await openDetail(page, client.fullName);
    const box = dialog.getByTestId("sifen-tab-correct-resend");
    await expect(box).toBeVisible();

    // AC1 · the reason is a quote: a red left bar and no box of its own.
    const reason = box.getByTestId("sifen-rejection-reason");
    await expect(reason).toContainText("SIFEN rejection reason");
    await expect(reason).toContainText(REASON); // AC2 · the text SIFEN returned, as is
    const style = await reason.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bar: cs.borderLeftWidth, bg: cs.backgroundColor, radius: cs.borderTopLeftRadius };
    });
    expect(style.bar).toBe("4px");
    expect(style.bg).toBe("rgba(0, 0, 0, 0)");
    expect(style.radius).toBe("0px");
    await expect(box.locator("svg")).toHaveCount(0); // no icon of a second alert inside the box

    // AC2 · the explanation is read at 14 px, not small gray text.
    const explanation = box.getByText(/resend it to SIFEN under the same CDC/);
    expect(await explanation.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);

    // AC3 · 44 px each, side by side, same height as «Close» in the footer.
    const correct = box.getByTestId("sifen-correct-resend-button");
    const nullify = box.getByTestId("sifen-nullify-number-button");
    const [bc, bn] = [(await correct.boundingBox())!, (await nullify.boundingBox())!];
    expect(Math.round(bc.height)).toBe(44);
    expect(Math.round(bn.height)).toBe(44);
    expect(Math.abs(bc.y - bn.y)).toBeLessThanOrEqual(1);
    expect(bc.x + bc.width).toBeLessThanOrEqual(bn.x + 1);
    const close = (await dialog.getByRole("button", { name: "Close" }).last().boundingBox())!;
    expect(Math.round(close.height)).toBe(44);

    // AC5 · wide: the amount sits on the right of the header.
    const label = (await dialog.getByText("Invoice", { exact: true }).first().boundingBox())!;
    const dlg = (await dialog.boundingBox())!;
    expect(label.x).toBeGreaterThan(dlg.x + dlg.width / 2);
  });

  test("AC3/AC5/AC6 · celular (360 px): botones apilados a todo el ancho, monto a la izquierda y sin scroll de lado", async ({ page, request }) => {
    const client = await seedRejected(request);
    await page.setViewportSize({ width: 360, height: 800 });
    const dialog = await openDetail(page, client.fullName);
    const box = dialog.getByTestId("sifen-tab-correct-resend");
    await expect(box).toBeVisible();

    const [bc, bn, bb] = [
      (await box.getByTestId("sifen-correct-resend-button").boundingBox())!,
      (await box.getByTestId("sifen-nullify-number-button").boundingBox())!,
      (await box.boundingBox())!,
    ];
    expect(Math.round(bc.height)).toBe(44);
    expect(Math.round(bn.height)).toBe(44);
    expect(bn.y).toBeGreaterThanOrEqual(bc.y + bc.height); // stacked
    expect(Math.abs(bc.width - bn.width)).toBeLessThanOrEqual(1);
    expect(bc.width).toBeGreaterThan(bb.width - 40); // the whole width of the box (minus its padding)

    // AC5 · «Invoice» and the amount start on the same left edge.
    const label = (await dialog.getByText("Invoice", { exact: true }).first().boundingBox())!;
    const amount = (await dialog.getByText("350.000", { exact: true }).first().boundingBox())!;
    expect(Math.abs(label.x - amount.x)).toBeLessThanOrEqual(1);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("AC4/AC6 · tema oscuro: el motivo se lee y el formulario de anulación usa los mismos botones de 44 px", async ({ page, request }) => {
    const client = await seedRejected(request);
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await page.setViewportSize({ width: 1280, height: 900 });
    const dialog = await openDetail(page, client.fullName);
    await expect(page.locator("html")).toHaveClass(/dark/);
    const box = dialog.getByTestId("sifen-tab-correct-resend");
    await expect(box.getByTestId("sifen-rejection-reason")).toContainText(REASON);

    await box.getByTestId("sifen-nullify-number-button").click();
    await expect(box.getByText(/inutiliz|invalidate|void/i).first()).toBeVisible();
    const confirm = box.getByTestId("sifen-nullify-number-confirm");
    await expect(confirm).toBeVisible();
    expect(Math.round((await confirm.boundingBox())!.height)).toBe(44);
    const cancel = box.getByRole("button", { name: "Cancel" });
    expect(Math.round((await cancel.boundingBox())!.height)).toBe(44);
    // Cancelling brings the two actions back.
    await cancel.click();
    await expect(box.getByTestId("sifen-correct-resend-button")).toBeVisible();
  });
});
