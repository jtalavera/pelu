import { expect, test, type Page } from "@playwright/test";
import { apiPostJson } from "../../fixtures/api";
import {
  applyChanges,
  approveSettlementApi,
  enableCommissionsGlobally,
  entriesOfInvoice,
  generateSettlements,
  issueInvoice,
  loginAdminUi,
  openCommissions,
  provisionCommissionWorld,
  restoreCommissionsGlobal,
  todayYmd,
  voidInvoice,
  type CommissionWorld,
} from "../../fixtures/commissions";

/**
 * HU-COM-42 · Movimientos: las comisiones anuladas tienen su propio filtro «Anuladas» y no cuentan en «Sin pagar»
 * (requirements/user_stories/HU-COM-42-movimientos-filtro-anuladas.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-42");
  await applyChanges(request, w.adminToken, [
    { scope: "BASE", value: "TAX_INCLUDED" },
    { scope: "DEFAULT_SERVICE", value: "40" },
  ]);
});

type Req = Parameters<typeof issueInvoice>[0];
const rows = (page: Page) => page.getByTestId("movement-row");

async function sale(request: Req, professionalId: number, service: { id: number; name: string }) {
  const inv = await issueInvoice(request, w.adminToken, [{ serviceId: service.id, name: service.name, professionalId }]);
  await entriesOfInvoice(request, w.adminToken, inv.id, 1);
  return inv;
}

/**
 * Ana: two sales in one settlement that is approved and paid; the first invoice is voided afterwards (already paid, the
 * deduction is left for her next settlement). Bea: a sale inside a draft settlement that is voided while still open (it nets
 * out) and a sale not settled yet.
 * Result: Paid 1 (Ana's kept sale), Voided 2 (Ana's paid-then-voided and Bea's draft one), Unpaid 1 (Bea's open sale).
 */
async function world(request: Req) {
  const paidThenVoided = await sale(request, w.ana.id, w.service);
  await sale(request, w.ana.id, w.service2);
  const [s] = await generateSettlements(request, w.adminToken, [w.ana.id]);
  await approveSettlementApi(request, w.adminToken, s.id);
  await apiPostJson(request, w.adminToken, `/api/commissions/settlements/${s.id}/pay`, { paymentMethod: "CASH", paidOn: todayYmd(), paymentReference: "" });
  await voidInvoice(request, w.adminToken, paidThenVoided.id);
  await entriesOfInvoice(request, w.adminToken, paidThenVoided.id, 2);

  const nettedInDraft = await sale(request, w.bea.id, w.service);
  await generateSettlements(request, w.adminToken, [w.bea.id]);
  await voidInvoice(request, w.adminToken, nettedInDraft.id);
  await entriesOfInvoice(request, w.adminToken, nettedInDraft.id, 2);
  await sale(request, w.bea.id, w.service2);
}

async function openMovements(page: Page) {
  await loginAdminUi(page, w);
  await openCommissions(page, "activity");
  await page.getByTestId("activity-tab-movements").click();
  await expect(page.getByTestId("commission-movements")).toBeVisible();
}

test("AC1 · AC2 · el filtro «Pago» tiene «Anuladas» y los conteos son excluyentes: Sin pagar + Pagadas + Anuladas = Todas", async ({ page, request }) => {
  await world(request);
  await openMovements(page);

  await expect(page.getByTestId("movements-pay-all")).toHaveText("All · 4");
  await expect(page.getByTestId("movements-pay-unpaid")).toHaveText("Unpaid · 1");
  await expect(page.getByTestId("movements-pay-paid")).toHaveText("Paid · 1");
  await expect(page.getByTestId("movements-pay-voided")).toHaveText("Voided · 2");
  await expect(page.getByTestId("movements-pay-all")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("movements-pay-hint")).toContainText("«Unpaid» includes Unsettled, Draft and Approved, without the voided ones.");
});

test("AC3 · «Sin pagar» muestra solo comisiones vigentes que aún no se liquidaron: ninguna anulada", async ({ page, request }) => {
  await world(request);
  await openMovements(page);

  await page.getByTestId("movements-pay-unpaid").click();
  await expect(page.getByTestId("movements-pay-unpaid")).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().getByTestId("movement-professional")).toHaveText(w.bea.name);
  await expect(rows(page).first().getByTestId("movement-status")).toContainText("Unsettled");
  await expect(page.getByTestId("movement-netted-status")).toHaveCount(0);
  await expect(page.getByTestId("movement-followup")).toHaveCount(0);
});

test("AC4 · AC5 · «Anuladas» muestra las anuladas, incluida la que ya estaba pagada (con lo que falta descontar), y «Pagadas» ya no la cuenta", async ({ page, request }) => {
  await world(request);
  await openMovements(page);

  await page.getByTestId("movements-pay-voided").click();
  await expect(page.getByTestId("movements-pay-voided")).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).getByTestId("movement-amount")).toHaveText(["Gs. 0", "Gs. 0"]);
  await expect(rows(page).getByTestId("movement-netted-status")).toHaveText(["Voided", "Voided"]);
  // The one that was already paid says how much is still to be deducted; it no longer reads «Paid».
  const paidThenVoided = rows(page).filter({ hasText: w.ana.name });
  await expect(paidThenVoided).toHaveCount(1);
  await expect(paidThenVoided.getByTestId("movement-status")).not.toContainText("Paid");
  await expect(paidThenVoided.getByTestId("movement-followup")).toHaveAttribute("data-kind", "PENDING");

  await page.getByTestId("movements-pay-paid").click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().getByTestId("movement-professional")).toHaveText(w.ana.name);
  await expect(rows(page).first().getByTestId("movement-status")).toContainText("Paid");
  await expect(page.getByTestId("movement-followup")).toHaveCount(0);
});

test("AC6 · el filtro «Anuladas» se combina con la búsqueda y «Todas» vuelve a mostrar todo", async ({ page, request }) => {
  await world(request);
  await openMovements(page);

  await page.getByTestId("movements-pay-voided").click();
  await page.getByRole("searchbox").fill(w.service.name);
  await page.getByTestId("movements-search").click();
  await expect(page.getByTestId("movements-pay-voided")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("movements-pay-voided")).toHaveText("Voided · 2");
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole("searchbox").fill(w.service2.name);
  await page.getByTestId("movements-search").click();
  await expect(page.getByTestId("movements-pay-voided")).toHaveText("Voided · 0");
  await expect(rows(page)).toHaveCount(0);

  await page.getByTestId("movements-pay-all").click();
  await page.getByRole("searchbox").fill("");
  await page.getByTestId("movements-search").click();
  await expect(rows(page)).toHaveCount(4);
});
