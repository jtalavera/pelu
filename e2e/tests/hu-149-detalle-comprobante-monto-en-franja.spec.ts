import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import {
  apiBaseUrl,
  apiPostJson,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { goToBillingHome } from "../fixtures/billing";

// HU-149 · Detalle de comprobante: «Factura» + monto + propina en una franja propia, con cualquier largo de nombre.
// requirements/user_stories/HU-149-detalle-comprobante-monto-en-franja.md
//
// SIFEN is unreachable in e2e: the state is fabricated through /api/admin/sifen-test-support (e2e profile only).

const DEMO_TENANT_ID = 1;
const LONG_NAME = "AGENCIA DE EVENTOS BRILLO S.R.L.";
const SHORT_NAME = "ANA GÓMEZ";

type Seed = Awaited<ReturnType<typeof seedCategoryServiceProfessional>>;

async function approvedInvoice(request: APIRequestContext, token: string, seed: Seed, name: string) {
  const fullName = `${name} ${Date.now()}`;
  const client = await apiPostJson<{ id: number }>(request, token, "/api/clients", {
    fullName,
    phone: null,
    email: null,
    ruc: null,
  });
  const invoice = await apiPostJson<{ id: number }>(request, token, "/api/invoices", {
    clientId: client.id,
    clientDisplayName: fullName,
    clientRucOverride: "80023456-1",
    clientIdentityDocumentOverride: null,
    lines: [{ serviceId: seed.serviceId, description: "Balayage", quantity: 1, unitPrice: 650000 }],
    payments: [{ method: "CASH", amount: 650000 }],
  });
  const res = await request.post(
    `${apiBaseUrl()}/api/admin/sifen-test-support/invoices/${invoice.id}/prepare-as-approved`,
  );
  expect(res.ok(), await res.text()).toBeTruthy();
  return invoice.id;
}

async function openDetail(page: Page, invoiceId: number): Promise<Locator> {
  await loginAsDemo(page);
  await page.goto("/app/billing");
  await goToBillingHome(page);
  await page.getByTestId(`billing-today-row-${invoiceId}`).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("invoice-detail-view")).toBeVisible({ timeout: 20_000 });
  return dialog;
}

/** AC1/AC2: the band is under the status line (no gap), «Invoice» + amount at the left, the tip at the right edge. */
async function expectAmountBand(dialog: Locator) {
  const block = dialog.getByTestId("invoice-detail-amount");
  await expect(block).toBeVisible();
  const [bb, lines, label, amount, tip, status] = [
    (await block.boundingBox())!,
    (await dialog.getByTestId("invoice-detail-lines").boundingBox())!,
    (await block.getByText("Invoice", { exact: true }).boundingBox())!,
    (await block.getByText("650.000", { exact: true }).boundingBox())!,
    (await block.getByText("Register tip").boundingBox())!,
    (await dialog.getByTestId("invoice-status-line").boundingBox())!,
  ];
  // The band spans the whole content width.
  expect(Math.abs(bb.x - lines.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(bb.x + bb.width - (lines.x + lines.width))).toBeLessThanOrEqual(2);
  // «Invoice» and the amount on the left, on one line; the tip chip at the right edge.
  expect(Math.abs(label.x - lines.x)).toBeLessThanOrEqual(2);
  expect(amount.x).toBeGreaterThanOrEqual(label.x + label.width - 1);
  expect(Math.abs(amount.y + amount.height / 2 - (label.y + label.height / 2))).toBeLessThanOrEqual(14);
  expect(Math.abs(tip.x + tip.width - (lines.x + lines.width))).toBeLessThanOrEqual(2);
  expect(tip.x).toBeGreaterThanOrEqual(amount.x + amount.width);
  // Directly under the status line: below it, and without a gap (the old layout left a whole row of air here).
  expect(bb.y).toBeGreaterThanOrEqual(status.y + status.height - 1);
  expect(bb.y - (status.y + status.height)).toBeLessThanOrEqual(24);
  return bb;
}

test.describe("HU-149 · Detalle de comprobante: el monto en una franja propia", () => {
  let token: string;
  let seed: Seed;

  test.beforeEach(async ({ request }) => {
    token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, "SIFEN_ELECTRONIC_INVOICING", false);
    seed = await seedCategoryServiceProfessional(request, token);
  });

  test("AC1/AC2 · escritorio: la franja del monto es la misma con un nombre largo y con uno corto", async ({ page, request }) => {
    test.setTimeout(90_000);
    const longId = await approvedInvoice(request, token, seed, LONG_NAME);
    const shortId = await approvedInvoice(request, token, seed, SHORT_NAME);
    await page.setViewportSize({ width: 1280, height: 900 });

    const longDialog = await openDetail(page, longId);
    const longBand = await expectAmountBand(longDialog);
    // The long name is on one line in this dialog, so the amount does not share it: the band is below the name block.
    const longName = (await longDialog.getByText(LONG_NAME).boundingBox())!;
    expect(longBand.y).toBeGreaterThan(longName.y + longName.height);
    await page.keyboard.press("Escape");

    const shortDialog = await openDetail(page, shortId);
    await expectAmountBand(shortDialog);
    const shortName = (await shortDialog.getByText(SHORT_NAME).boundingBox())!;
    const shortBand = (await shortDialog.getByTestId("invoice-detail-amount").boundingBox())!;
    expect(shortBand.y).toBeGreaterThan(shortName.y + shortName.height);
  });

  test("AC3 · celular (360 px): la misma franja y sin scroll de lado", async ({ page, request }) => {
    test.setTimeout(90_000);
    const longId = await approvedInvoice(request, token, seed, LONG_NAME);
    await page.setViewportSize({ width: 360, height: 800 });
    const dialog = await openDetail(page, longId);
    await expectAmountBand(dialog);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
