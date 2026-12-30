import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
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

// HU-147 · «Comprobantes de hoy»: «Corregir y reenviar» pasa del botón de la fila al menú «⋮» de esa fila.
// La fila a corregir solo lleva la pastilla «Requiere atención» y mide lo mismo que las demás.
//
// SIFEN is unreachable in e2e: states are fabricated through /api/admin/sifen-test-support (e2e profile only).

const DEMO_TENANT_ID = 1;
const SIFEN_FLAG = "SIFEN_ELECTRONIC_INVOICING";
const LONG_NAME = "AGENCIA DE EVENTOS BRILLO S.R.L.";

type Seed = Awaited<ReturnType<typeof seedCategoryServiceProfessional>>;
type Sifen = "APPROVED" | "REJECTED" | "PENDING_VERIFICATION";

async function createInvoice(request: APIRequestContext, token: string, seed: Seed, name: string, sifen: Sifen) {
  const fullName = `${name} ${Date.now()}`;
  const client = await apiPostJson<{ id: number }>(request, token, "/api/clients", {
    fullName,
    phone: null,
    email: null,
    ruc: null,
  });
  const invoice = await apiPostJson<{ id: number; invoiceNumberFormatted: string }>(request, token, "/api/invoices", {
    clientId: client.id,
    clientDisplayName: fullName,
    clientRucOverride: null,
    clientIdentityDocumentOverride: null,
    lines: [{ serviceId: seed.serviceId, description: seed.serviceFullName, quantity: 1, unitPrice: 45000 }],
    payments: [{ method: "CASH", amount: 45000 }],
  });
  const res = await request.post(
    `${apiBaseUrl()}/api/admin/sifen-test-support/invoices/${invoice.id}/prepare-with-status/${sifen}`,
  );
  expect(res.ok(), await res.text()).toBeTruthy();
  return invoice;
}

function row(page: Page, id: number) {
  return page.getByTestId(`billing-today-row-${id}`);
}

async function openToday(page: Page) {
  await loginAsDemo(page);
  await page.goto("/app/billing");
  await goToBillingHome(page);
}

test.describe("HU-147 · Comprobantes de hoy: «Corregir y reenviar» en el menú ⋮", () => {
  let token: string;
  let seed: Seed;

  test.beforeEach(async ({ request }) => {
    token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, SIFEN_FLAG, false);
    seed = await seedCategoryServiceProfessional(request, token);
  });

  test("AC1 · AC3 · sin botón en la fila; la fila a corregir mide lo mismo; solo ella tiene la opción", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const approved = await createInvoice(request, token, seed, "E2E HU147 aprobada", "APPROVED");
    const inProcess = await createInvoice(request, token, seed, "E2E HU147 proceso", "PENDING_VERIFICATION");
    const rejected = await createInvoice(request, token, seed, LONG_NAME, "REJECTED");

    await page.setViewportSize({ width: 1280, height: 900 });
    await openToday(page);
    const rejectedRow = row(page, rejected.id);
    await expect(rejectedRow.getByText("Needs attention", { exact: true })).toBeVisible({ timeout: 30_000 });

    // AC1 — no row button, and the row is as tall as an approved one.
    await expect(page.locator('[data-testid^="today-row-correct-resend-"]')).toHaveCount(0);
    await expect(rejectedRow.getByRole("button", { name: "Correct and resend" })).toHaveCount(0);
    const rejectedBox = (await rejectedRow.boundingBox())!;
    const approvedBox = (await row(page, approved.id).boundingBox())!;
    expect(Math.abs(rejectedBox.height - approvedBox.height)).toBeLessThanOrEqual(1);

    // AC3 — only the rejected (issued, needs attention) row offers the action.
    await page.getByTestId(`billing-today-menu-${approved.id}-trigger`).click();
    await expect(page.getByTestId(`billing-today-menu-${approved.id}-item-detail`)).toBeVisible();
    await expect(page.getByTestId(`billing-today-menu-${approved.id}-item-correct-resend`)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByTestId(`billing-today-menu-${inProcess.id}-trigger`).click();
    await expect(page.getByTestId(`billing-today-menu-${inProcess.id}-item-detail`)).toBeVisible();
    await expect(page.getByTestId(`billing-today-menu-${inProcess.id}-item-correct-resend`)).toHaveCount(0);
    await page.keyboard.press("Escape");
  });

  test("AC2 · la acción es la primera opción del menú y abre el formulario de corrección", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const rejected = await createInvoice(request, token, seed, "E2E HU147 rechazada", "REJECTED");

    await page.setViewportSize({ width: 1280, height: 900 });
    await openToday(page);
    await expect(row(page, rejected.id).getByText("Needs attention", { exact: true })).toBeVisible({
      timeout: 30_000,
    });

    await page.getByTestId(`billing-today-menu-${rejected.id}-trigger`).click();
    const item = page.getByTestId(`billing-today-menu-${rejected.id}-item-correct-resend`);
    await expect(item).toBeVisible();
    await expect(item).toContainText("Correct and resend");
    // First option of the menu, before the KuDE sharing ones.
    const first = page.getByRole("menu").getByRole("menuitem").first();
    await expect(first).toHaveAttribute("data-testid", `billing-today-menu-${rejected.id}-item-correct-resend`);

    await item.click();
    const form = page.getByRole("dialog", { name: /^Correct and resend/ });
    await expect(form).toBeVisible();
    await expect(
      form.getByRole("heading", { name: new RegExp(`Correct and resend — Invoice #${rejected.invoiceNumberFormatted}`) }),
    ).toBeVisible();
  });

  test("AC1 · AC2 · en el celular la tarjeta tampoco lleva el botón y el menú ofrece la acción", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const approved = await createInvoice(request, token, seed, "E2E HU147 cel aprobada", "APPROVED");
    const rejected = await createInvoice(request, token, seed, LONG_NAME, "REJECTED");

    await page.setViewportSize({ width: 390, height: 844 });
    await openToday(page);
    const card = row(page, rejected.id);
    await expect(card.getByText("Needs attention", { exact: true })).toBeVisible({ timeout: 30_000 });

    await expect(page.locator('[data-testid^="today-row-correct-resend-"]')).toHaveCount(0);
    const rejectedBox = (await card.boundingBox())!;
    const approvedBox = (await row(page, approved.id).boundingBox())!;
    // The long name can take a second line on a phone, but the card has no extra button row.
    expect(rejectedBox.height - approvedBox.height).toBeLessThan(30);

    await page.getByTestId(`billing-today-menu-${rejected.id}-trigger`).click();
    await expect(page.getByTestId(`billing-today-menu-${rejected.id}-item-correct-resend`)).toBeVisible();
    await page.getByTestId(`billing-today-menu-${rejected.id}-item-correct-resend`).click();
    await expect(page.getByRole("dialog", { name: /^Correct and resend/ })).toBeVisible();
  });

  test("AC4 · el detalle del comprobante conserva su acción «Corregir y reenviar»", async ({ page, request }) => {
    test.setTimeout(90_000);
    const rejected = await createInvoice(request, token, seed, "E2E HU147 historial", "REJECTED");
    await page.setViewportSize({ width: 1280, height: 900 });
    // The detail of the invoice (opened from the today row) still offers the action as before;
    // the invoice-history row button is covered by issue-175-corregir-y-reenviar.spec.ts.
    await openToday(page);
    await row(page, rejected.id).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("sifen-correct-resend-button")).toBeVisible({ timeout: 15_000 });
  });
});
