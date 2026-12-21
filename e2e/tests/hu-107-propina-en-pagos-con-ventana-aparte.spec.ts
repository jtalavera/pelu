import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiGetJson, apiPostJson } from "../fixtures/api";
import { issueInvoice, loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";
import { goToBillingHome } from "../fixtures/billing";
import { showTipsDetail } from "../fixtures/ui";

/**
 * HU-107 · Detalle del comprobante: la propina es una línea de «Pagos» y el formulario se abre en una
 * ventana chica aparte, así el detalle nunca se agranda.
 * requirements/user_stories/HU-107-propina-en-pagos-con-ventana-aparte.md
 *
 * Cobertura por criterio:
 *  AC1 una línea dentro de «Pagos» (sin tarjeta ni solapa que se despliega)
 *  AC2 «+ Register tip» abre una ventana aparte y el detalle no cambia de tamaño
 *  AC3 al registrar: la ventana se cierra y la propina queda como una línea más (con «Void» para el admin)
 *  AC4 «Cancel» cierra la ventana sin registrar nada
 *  AC5 móvil (360 px) sin desplazamiento horizontal, tema oscuro, ventana dentro de la pantalla
 *  (la pantalla «Comprobante emitido» conserva su tarjeta: hu-73 AC1-3)
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Propina en pagos", { commissionsEnabled: false });
});

type TipsResponse = { items: { source: string; id: number | null; amount: number; voided: boolean }[] };

async function invoiceByAna(request: APIRequestContext) {
  return issueInvoice(request, w.adminToken, [{ serviceId: w.service.id, name: w.service.name, professionalId: w.ana.id }]);
}

async function openDetail(page: Page, invoiceId: number) {
  await loginAdminUi(page, w);
  await page.goto("/app/billing");
  await goToBillingHome(page);
  await page.getByTestId(`billing-today-row-${invoiceId}`).click();
  await expect(page.getByTestId("invoice-detail-view")).toBeVisible({ timeout: 30_000 });
}

/** The invoice-detail dialog (the first dialog; the tip form, when open, is a second one on top). */
const detail = (page: Page) => page.getByRole("dialog").first();

test("AC1: sin propina, solo queda un enlace discreto bajo el monto: sin tarjeta, sin solapa que se despliega y sin formulario a la vista (HU-121)", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const inv = await invoiceByAna(request);
  await openDetail(page, inv.id);

  const tips = page.getByTestId("invoice-tips");
  await expect(tips).toBeVisible();
  await expect(tips).toHaveAttribute("data-state", "none");
  await expect(page.getByTestId("invoice-tips-toggle")).toHaveCount(0);
  await expect(page.getByTestId("invoice-tips-chip")).toHaveCount(0);
  await expect(page.getByTestId("invoice-tips-form")).toHaveCount(0);
  await expect(page.getByTestId("invoice-tips-empty")).toBeVisible();
  await expect(page.getByTestId("invoice-tips-open-form")).toHaveText("+ Register tip");

  // HU-121: it sits in the header, under the invoice amount, not inside the «Payments» block.
  const tipsBox = (await tips.boundingBox())!;
  const itemsBox = (await page.getByRole("heading", { name: "Items" }).boundingBox())!;
  expect(tipsBox.y).toBeLessThan(itemsBox.y);
  const payments = detail(page).locator("section").filter({ has: page.getByRole("heading", { name: "Payments" }) });
  await expect(payments.getByTestId("invoice-tips")).toHaveCount(0);
});

test("AC2-3: «+ Register tip» abre una ventana aparte, el detalle no se agranda y al registrar queda como una línea más", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const inv = await invoiceByAna(request);
  await openDetail(page, inv.id);

  const before = (await detail(page).boundingBox())!;
  await page.getByTestId("invoice-tips-open-form").click();

  // The form is a dialog of its own (a second dialog on top), not part of the invoice.
  await expect(page.getByRole("dialog")).toHaveCount(2);
  const form = page.getByTestId("invoice-tips-form");
  await expect(form).toBeVisible();
  await expect(page.getByRole("dialog").last().getByRole("heading", { name: "Register tip" })).toBeVisible();
  await expect(page.getByRole("dialog").last().getByTestId("invoice-tips-form")).toBeVisible();
  const whileOpen = (await detail(page).boundingBox())!;
  expect(Math.abs(whileOpen.height - before.height)).toBeLessThan(2);

  const row = form.getByTestId("invoice-tips-row").first();
  await row.getByLabel(/Tip amount/).fill("10000");
  await row.getByLabel(/How was it paid/).selectOption("CASH");
  await expect(form.getByTestId("invoice-tips-submit")).toHaveText("Register · 10.000");
  await form.getByTestId("invoice-tips-submit").click();

  // The dialog closes and the tip is one more line (with who, how it was paid and the amount).
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByTestId("invoice-tips")).toHaveAttribute("data-state", "registered");
  // HU-121: after registering, the sheet opens on who got the tip (who, how it was paid, amount).
  await expect(page.getByTestId("invoice-tips-notice")).toContainText("Tips registered in the cash register");
  await expect(page.getByTestId("invoice-tips-open-form")).toHaveText("+ Add another tip");
  // The detail grew only by one «Collected with tip» row, not by a whole form.
  const after = (await detail(page).boundingBox())!;
  expect(after.height - before.height).toBeLessThan(260);
  await showTipsDetail(page);
  const list = page.getByTestId("invoice-tips-list");
  await expect(list).toContainText(w.ana.name);
  await expect(list).toContainText("Cash");
  await expect(list).toContainText("10.000");

  const tips = await apiGetJson<TipsResponse>(request, w.adminToken, `/api/invoices/${inv.id}/tips`);
  expect(tips.items.filter((i) => i.source === "LATE" && !i.voided)).toHaveLength(1);
  // The administrator can still void it, from the same line.
  const tipId = tips.items.find((i) => i.source === "LATE")!.id!;
  await expect(page.getByTestId(`invoice-tip-void-${tipId}`)).toBeVisible();
});

test("AC4: «Cancel» cierra la ventana sin registrar nada", async ({ page, request }) => {
  test.setTimeout(90_000);
  const inv = await invoiceByAna(request);
  await openDetail(page, inv.id);

  await page.getByTestId("invoice-tips-open-form").click();
  await page.getByTestId("invoice-tips-row").first().getByLabel(/Tip amount/).fill("5000");
  await page.getByTestId("invoice-tips-cancel").click();

  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByTestId("invoice-tips-form")).toHaveCount(0);
  await expect(page.getByTestId("invoice-tips")).toHaveAttribute("data-state", "none");
  const tips = await apiGetJson<TipsResponse>(request, w.adminToken, `/api/invoices/${inv.id}/tips`);
  expect(tips.items.filter((i) => i.source === "LATE")).toHaveLength(0);
});

test("AC5: en el móvil y en tema oscuro la línea cabe, la ventana entra en la pantalla y «Register» se alcanza", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const inv = await invoiceByAna(request);
  await apiPostJson(request, w.adminToken, `/api/invoices/${inv.id}/tips`, {
    tips: [{ professionalId: w.ana.id, amount: 10000, paymentMethod: "CASH" }],
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await openDetail(page, inv.id);

  await expect(page.locator("html")).toHaveClass(/dark/);
  await showTipsDetail(page);
  await expect(page.getByTestId("invoice-tips-list")).toContainText("10.000");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await page.getByTestId("invoice-tips-open-form").click();
  const dialog = page.getByRole("dialog").last();
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(box.y + box.height).toBeLessThanOrEqual(740);
  const submit = page.getByTestId("invoice-tips-submit");
  await submit.scrollIntoViewIfNeeded();
  const sbox = (await submit.boundingBox())!;
  expect(sbox.height).toBeGreaterThanOrEqual(43);
  expect(sbox.y + sbox.height).toBeLessThanOrEqual(740);
});
