import { rucFor } from "../fixtures/ruc";
import { expect, test, type Page } from "@playwright/test";
import {
  API_BASE,
  apiPostJson,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  type SeededSalon,
} from "../fixtures/api";
import { DEMO_EMAIL, DEMO_PASSWORD, loginAs, loginAsDemo } from "../fixtures/auth";
import { openDashboardMore } from "../fixtures/dashboard";
import { setControlledInputValue } from "../fixtures/ui";
import { ensurePaymentMethodChosen } from "../fixtures/invoice";
import { showPaymentAmounts, withThousands } from "../fixtures/billing";
import {
  addFichaLine,
  expandFichaLine,
  openFichaDialog,
  openNewFichaDialog,
  pickFichaClient,
  pickLineProfessional,
  pickLineService,
  clickFichaMenuItem,
} from "../fixtures/fichas";

test.describe.configure({ mode: "serial" });

type ServiceRecordSeed = { id: number; status: string };

/** Seeds a second professional (distinct from `seedCategoryServiceProfessional`'s). */
async function seedProfessional(
  request: import("@playwright/test").APIRequestContext,
  token: string,
  fullName: string,
): Promise<{ id: number; fullName: string }> {
  // Names are stored in UPPERCASE (issue #155 AC3) — return what's actually displayed,
  // not the mixed-case string sent above.
  return apiPostJson<{ id: number; fullName: string }>(request, token, "/api/professionals", {
    fullName,
    phone: null,
    email: null,
    photoDataUrl: null,
  });
}

async function createServiceRecordApi(
  request: import("@playwright/test").APIRequestContext,
  token: string,
  body: {
    clientId: number;
    lines: Array<{
      serviceId: number;
      professionalId: number;
      quantity?: number;
      unitPrice?: number;
    }>;
    tips?: Array<{ professionalId: number; amount: number }>;
  },
): Promise<ServiceRecordSeed> {
  return apiPostJson<ServiceRecordSeed>(request, token, "/api/service-records", {
    clientId: body.clientId,
    lines: body.lines.map((l) => ({
      serviceId: l.serviceId,
      professionalId: l.professionalId,
      quantity: l.quantity ?? 1,
      unitPrice: l.unitPrice ?? 50000,
    })),
    tips: body.tips ?? [],
  });
}

/**
 * The dashboard's "Today's service records" shows every OPEN ficha of the day; the paid / voided ones
 * wait in a folded list that pages 12 at a time with a "More (n)" button. When other tests (or other
 * tenants' demo activity) have already created same-day records, a freshly-created card may sit in
 * that folded list — open it and click "More" until every fetched record is visible so assertions
 * don't depend on how much unrelated "today" activity already exists.
 */
async function revealAllTodayRecords(page: Page): Promise<void> {
  await openDashboardMore(page, "records");
  // The paid / voided fichas wait in the folded «Cobradas y anuladas»: open it before paging.
  await expect(page.getByTestId("dashboard-service-record-card").first()).toBeVisible({ timeout: 20_000 });
  const closedToggle = page.getByTestId("dashboard-service-records-closed-toggle");
  if (
    (await closedToggle.isVisible().catch(() => false)) &&
    (await closedToggle.getAttribute("aria-expanded")) !== "true"
  ) {
    await closedToggle.click();
  }
  const moreButton = page.getByTestId("dashboard-service-records-more");
  // Each click reveals 12 more (DASHBOARD_SERVICE_RECORDS_CAP) — a generous cap so this keeps
  // working as the full suite (and its own same-day fichas) grows well past what 10 clicks (132
  // records) could ever reveal.
  for (let i = 0; i < 200 && (await moreButton.isVisible().catch(() => false)); i++) {
    await moreButton.click();
  }
}

test.describe("Issue #53 · Ficha de servicio", () => {
  let seed: SeededSalon;
  let secondProfessional: { id: number; fullName: string };
  let secondService: { id: number; fullName: string };

  test.beforeEach(async ({ request }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    seed = await seedCategoryServiceProfessional(request, token);
    secondProfessional = await seedProfessional(request, token, `E2E Prof2 ${Date.now()}`);
    const secondServiceName = `E2E Svc2 ${Date.now()}`;
    const svc = await apiPostJson<{ id: number }>(request, token, "/api/services", {
      name: secondServiceName,
      categoryId: seed.categoryId,
      priceMinor: 30000,
      durationMinutes: 30,
    });
    secondService = { id: svc.id, fullName: secondServiceName };
  });

  test("AC1+AC3+AC9 · crear ficha con varios servicios, profesionales distintos y propinas; editar mientras está abierta", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const client = await seedClient(request, token, `E2E Ficha ${Date.now()}`);

    await loginAsDemo(page);
    await page.goto("/app/hoy");
    const dlg = await openNewFichaDialog(page);
    await pickFichaClient(page, dlg, client.fullName);

    // The new ficha starts with one blank line; add the second one.
    await pickLineService(page, 0, seed.serviceFullName);
    await pickLineProfessional(page, 0, seed.professionalFullName);
    await addFichaLine(dlg);
    await pickLineService(page, 1, secondService.fullName);
    await pickLineProfessional(page, 1, secondProfessional.fullName);

    // Total = sum of both service prices (50.000 + 30.000), dot-separator, no decimals.
    await expect(dlg.getByTestId("service-record-total")).toContainText("80.000");

    // Tips (folded) show one row per distinct professional on the lines.
    await clickFichaMenuItem(page, dlg, "service-record-tips-toggle");
    const tipInput1 = page.locator(`#service-record-tip-${seed.professionalId}`);
    const tipInput2 = page.locator(`#service-record-tip-${secondProfessional.id}`);
    await setControlledInputValue(tipInput1, "5000");
    await expect(tipInput1).toHaveValue("5.000");
    await setControlledInputValue(tipInput2, "3000");
    await expect(tipInput2).toHaveValue("3.000");

    await dlg.getByTestId("service-record-submit").click();
    await expect(page.getByTestId("service-records-toast")).toContainText("Record saved.", {
      timeout: 15_000,
    });
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // AC3/AC9: the just-created record is still Open → reopen it from the list and edit it there.
    const dialog = await openFichaDialog(page, client.fullName);
    await expect(dialog.getByTestId("service-record-status")).toHaveText(/Open/);
    await expect(dialog.getByTestId("service-record-total")).toContainText("80.000");

    await addFichaLine(dialog);
    await pickLineService(page, 2, seed.serviceFullName);
    await pickLineProfessional(page, 2, seed.professionalFullName);
    await dialog.getByTestId("service-record-submit").click();
    await expect(page.getByTestId("service-records-toast")).toContainText("Changes saved.", {
      timeout: 15_000,
    });

    // Reload the detail fresh (new GET) and confirm the added line truly persisted —
    // this is the issue #119 AC7 regression guard for edits to an OPEN record.
    const dialog2 = await openFichaDialog(page, client.fullName);
    await expect(dialog2.getByTestId("service-record-total")).toContainText("130.000", {
      timeout: 15_000,
    });
    await expect(dialog2.getByTestId("service-record-line")).toHaveCount(3);
  });

  test("AC2 · si el cliente no existe, se puede crear uno nuevo desde la ficha", async ({ page }) => {
    const newClientName = `E2E New Client ${Date.now()}`;

    await loginAsDemo(page);
    await page.goto("/app/hoy");
    const dlg0 = await openNewFichaDialog(page);
    await dlg0.getByLabel("Search or select client").fill(newClientName);
    await page.getByRole("button", { name: "+ Create new client" }).click();

    await expect(page).toHaveURL(/\/app\/clients/);
    const dlg = page.getByRole("dialog");
    await expect(dlg.getByLabel("Full name")).toHaveValue(newClientName);
    await dlg.getByRole("button", { name: "Save" }).click();

    // Round trip back into the ficha dialog with the new client selected.
    await expect(page).toHaveURL(/\/app\/service-records/);
    // Names are stored in UPPERCASE (issue #155 AC3) once saved, regardless of the case typed above.
    const dlg2 = page.getByRole("dialog");
    await expect(dlg2.getByLabel("Search or select client")).toHaveValue(newClientName.toUpperCase());

    await pickLineService(page, 0, seed.serviceFullName);
    await pickLineProfessional(page, 0, seed.professionalFullName);
    await dlg2.getByTestId("service-record-submit").click();
    await expect(page.getByTestId("service-records-toast")).toContainText("Record saved.", {
      timeout: 15_000,
    });
  });

  test("AC4+AC6 · generar comprobante prellena la factura, cierra la ficha y la vuelve inmutable", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    // Unique per run: the Client entity enforces per-tenant RUC uniqueness, and this spec can
    // run alongside others (e.g. issue-96) that also create a client with a RUC.
    const clientRuc = rucFor(`800${Date.now()}`);
    const client = await seedClient(request, token, `E2E GenInv ${Date.now()}`, undefined, clientRuc);
    const record = await createServiceRecordApi(request, token, {
      clientId: client.id,
      lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId }],
      tips: [{ professionalId: seed.professionalId, amount: 4000 }],
    });

    await loginAsDemo(page);
    await page.goto("/app/hoy");
    const dialogOpen = await openFichaDialog(page, client.fullName);
    await expect(dialogOpen.getByTestId("service-record-status")).toHaveText(/Open/);
    // "Charge" is the dialog's primary action; it opens Billing with the ficha prefilled.
    await dialogOpen.getByTestId("service-record-generate-invoice").click();

    // Lands on Billing → New Invoice, prefilled with the ficha's client, RUC, service and tips.
    await expect(page).toHaveURL(/\/app\/billing/);
    await expect(page.getByRole("heading", { name: "Issue Invoice" })).toBeVisible();
    await expect(page.getByText(client.fullName)).toBeVisible();
    // Issue #119 AC9: the client's RUC is carried over from the ficha into the invoice form.
    await expect(page.locator("#client-identity-document-type")).toHaveValue("RUC");
    await expect(page.locator("#client-identity-document-number")).toHaveValue(withThousands(clientRuc));
    await expect(page.locator("#line-price-0")).toHaveValue("50.000");
    // Issue #137: Propinas is a read-only text value (like Subtotal/Pendiente), not an input.
    await expect(page.locator("#billing-tips-amount")).toHaveText("4.000");
    // Issue #384: the payment auto-fills to cover the invoice total (50.000) plus the tip (4.000).
    await showPaymentAmounts(page);
    await expect(page.locator("#pay-amount-0")).toHaveValue("54.000");

    await ensurePaymentMethodChosen(page);
    const [res] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes("/api/invoices") &&
          r.request().method() === "POST" &&
          !r.url().includes("/void"),
      ),
      page.getByRole("button", { name: "Issue invoice" }).click(),
    ]);
    expect(res.ok(), await res.text()).toBeTruthy();
    await expect(page.getByRole("alert").filter({ hasText: "Invoice issued" })).toBeVisible({
      timeout: 15_000,
    });

    // The ficha auto-closed and can no longer be modified.
    const closed = await openFichaDialog(page, client.fullName);
    await expect(closed.getByTestId("service-record-status")).toHaveText(/Paid/);
    await expect(closed.getByTestId("service-record-submit")).toHaveCount(0);
    await expect(closed.getByTestId("service-record-void-open")).toHaveCount(0);
    await expect(closed.getByTestId("service-record-generate-invoice")).toHaveCount(0);

    // Backend also rejects a direct modification attempt.
    const putRes = await request.put(`${API_BASE}/api/service-records/${record.id}`, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      data: {
        clientId: client.id,
        lines: [
          { serviceId: seed.serviceId, professionalId: seed.professionalId, quantity: 1, unitPrice: 50000 },
        ],
        tips: [],
      },
    });
    expect(putRes.status()).toBe(409);
    const body = (await putRes.json()) as { error?: string };
    expect(body.error).toBe("SERVICE_RECORD_NOT_OPEN");
  });

  test("AC5 · anular una ficha abierta la vuelve inmutable", async ({ page, request }) => {
    const token = await loginAsDemoApi(request);
    const client = await seedClient(request, token, `E2E Void ${Date.now()}`);
    const record = await createServiceRecordApi(request, token, {
      clientId: client.id,
      lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId }],
    });

    await loginAsDemo(page);
    await page.goto("/app/hoy");
    const dialogV = await openFichaDialog(page, client.fullName);
    await clickFichaMenuItem(page, dialogV, "service-record-void-open");
    await dialogV.getByLabel("Reason").fill("Cliente se retiró antes de comenzar");
    await dialogV.getByTestId("service-record-void-confirm").click();
    // Voiding closes the dialog and a toast confirms it on the list.
    await expect(page.getByTestId("service-records-toast")).toContainText("Record voided.", {
      timeout: 15_000,
    });
    const voided = await openFichaDialog(page, client.fullName);
    await expect(voided.getByTestId("service-record-status")).toHaveText(/Voided/, { timeout: 15_000 });
    await expect(voided.getByText(/Cliente se retiró antes de comenzar/)).toBeVisible();
    await expect(voided.getByTestId("service-record-submit")).toHaveCount(0);

    const putRes = await request.put(`${API_BASE}/api/service-records/${record.id}`, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      data: {
        clientId: client.id,
        lines: [
          { serviceId: seed.serviceId, professionalId: seed.professionalId, quantity: 1, unitPrice: 50000 },
        ],
        tips: [],
      },
    });
    expect(putRes.status()).toBe(409);
  });

  test("AC7 · el dashboard muestra las fichas de hoy ordenadas de más nueva a más vieja", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const olderClient = await seedClient(request, token, `E2E Older ${Date.now()}`);
    await createServiceRecordApi(request, token, {
      clientId: olderClient.id,
      lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId }],
    });
    await new Promise((r) => setTimeout(r, 1100));
    const newerClient = await seedClient(request, token, `E2E Newer ${Date.now()}`);
    const newerRecord = await createServiceRecordApi(request, token, {
      clientId: newerClient.id,
      lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId }],
    });

    await loginAsDemo(page);
    await page.goto("/app/hoy");
        await revealAllTodayRecords(page);
    await expect(page.getByText(newerClient.fullName)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(olderClient.fullName)).toBeVisible();

    // Names are stored in UPPERCASE (issue #155 AC3) — match case-insensitively.
    const cards = page.getByTestId("dashboard-service-record-card").filter({ hasText: /E2E (Newer|Older)/i });
    const firstCardText = await cards.first().innerText();
    expect(firstCardText).toContain(newerClient.fullName);

    // Issue #119 AC10: status grouping (Open, Closed, Voided) beats recency — voiding the
    // newer record must push it after the still-open older one, even though it's newer.
    await request.post(`${API_BASE}/api/service-records/${newerRecord.id}/void`, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      data: { voidReason: "E2E void for ordering test" },
    });
    await page.reload();
    await revealAllTodayRecords(page);
    await expect(page.getByText(olderClient.fullName)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(newerClient.fullName)).toBeVisible();
    const reorderedCards = page.getByTestId("dashboard-service-record-card").filter({ hasText: /E2E (Newer|Older)/i });
    const firstCardAfterVoid = await reorderedCards.first().innerText();
    expect(firstCardAfterVoid).toContain(olderClient.fullName);
  });

  test("AC10 · el dashboard muestra todas las fichas abiertas de hoy, sin tope de 12", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const capMarker = `E2E Cap ${Date.now()}`;
    for (let i = 0; i < 15; i++) {
      const client = await seedClient(request, token, `${capMarker} ${i}`);
      await createServiceRecordApi(request, token, {
        clientId: client.id,
        lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId }],
      });
    }

    await loginAsDemo(page);
    await page.goto("/app/hoy");
    await openDashboardMore(page, "records");
    await expect(page.getByText(capMarker, { exact: false }).first()).toBeVisible({
      timeout: 15_000,
    });

    // Every OPEN ficha of the day is on view; «Más» only pages the paid / voided ones.
    const cards = page.getByTestId("dashboard-service-record-card").filter({ hasText: capMarker });
    await expect(cards).toHaveCount(15);
    await expect(page.getByTestId("dashboard-service-records-more")).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/hoy$/);
  });

  test("AC8 · historial de fichas con filtros de búsqueda", async ({ page, request }) => {
    const token = await loginAsDemoApi(request);
    const client = await seedClient(request, token, `E2E History ${Date.now()}`);
    await createServiceRecordApi(request, token, {
      clientId: client.id,
      lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId }],
    });

    await loginAsDemo(page);
    await page.goto("/app/service-records");
    await page.getByTestId("service-records-chip-all").click();
    await page.locator("#service-record-history-text-filter").fill(client.fullName);
    const row = page.locator('[data-testid^="service-record-row-"]').filter({ hasText: client.fullName });
    await expect(row).toHaveCount(1, { timeout: 15_000 });

    // Status filter (folded under "Filters") to a non-matching status hides the row.
    await page.getByTestId("service-records-filters-toggle").click();
    await page.getByLabel("Status").selectOption("VOIDED");
    await expect(row).toHaveCount(0);
    await page.getByLabel("Status").selectOption("");
    await expect(row).toHaveCount(1, { timeout: 15_000 });

    // Rows-per-page selector offers the 5/10/20-style paging of the design system.
    const pageSizeSelect = page.getByLabel("Rows per page:");
    await expect(pageSizeSelect.locator("option")).toHaveCount(3);
    await pageSizeSelect.selectOption({ index: 2 });
    await expect(row).toHaveCount(1, { timeout: 15_000 });
  });

  test("Acceso restringido · el ítem de navegación no aparece para profesionales", async ({ page }) => {
    const adminRes = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: DEMO_EMAIL, password: DEMO_PASSWORD }),
    });
    const { accessToken } = (await adminRes.json()) as { accessToken: string };
    const email = `hu53prof${Date.now()}@test.com`;
    const createRes = await fetch(`${API_BASE}/api/professionals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ fullName: `E2E Prof Access ${Date.now()}`, email }),
    });
    const created = (await createRes.json()) as { id: number };
    const grantRes = await fetch(`${API_BASE}/api/professionals/${created.id}/grant-access`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const { rawToken } = (await grantRes.json()) as { rawToken: string };
    const password = "ValidPass1!";
    await fetch(`${API_BASE}/api/auth/activate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: rawToken, password, confirmPassword: password }),
    });

    await loginAs(page, email, password);
    await page.goto("/app/hoy");
    // She lands on the Inicio (open fichas of the day); the full "Service records" screen stays admin-only.
    await expect(page).toHaveURL(/\/app\/hoy$/);
    await expect(page.getByRole("link", { name: "Service records" })).toHaveCount(0);
  });
});
