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
 * HU-COM-36 · Movimientos: una comisión ya cobrada cuyo comprobante se anula dice qué pasa con la plata
 * (requirements/user_stories/HU-COM-36-comision-anulada-por-descontar.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-36");
  await applyChanges(request, w.adminToken, [
    { scope: "BASE", value: "TAX_INCLUDED" },
    { scope: "DEFAULT_SERVICE", value: "40" },
  ]);
});

type Req = Parameters<typeof issueInvoice>[0];

const tomorrowYmd = () => {
  const d = new Date(`${todayYmd()}T12:00:00`);
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
};
const digits = (text: string) => Number(text.replace(/\D+/g, ""));

/** Ana sells, her settlement is generated, approved and paid; then the invoice is voided. */
async function paidThenVoided(request: Req) {
  const inv = await issueInvoice(request, w.adminToken, [{ serviceId: w.service.id, name: w.service.name, professionalId: w.ana.id }]);
  const [original] = await entriesOfInvoice(request, w.adminToken, inv.id, 1);
  const [s] = await generateSettlements(request, w.adminToken, [w.ana.id]);
  await approveSettlementApi(request, w.adminToken, s.id);
  await apiPostJson(request, w.adminToken, `/api/commissions/settlements/${s.id}/pay`, {
    paymentMethod: "CASH",
    paidOn: todayYmd(),
    paymentReference: "",
  });
  await voidInvoice(request, w.adminToken, inv.id);
  await entriesOfInvoice(request, w.adminToken, inv.id, 2);
  return { inv, amount: original.commissionAmount, settlement: s };
}

async function openMovements(page: Page) {
  await loginAdminUi(page, w);
  await openCommissions(page, "activity");
  await page.getByTestId("activity-tab-movements").click();
  await expect(page.getByTestId("commission-movements")).toBeVisible();
}

test("AC1 · pagada y luego anulada: dice «Voided» (HU-COM-42) y cuánto se descuenta de su próxima liquidación", async ({ page, request }) => {
  const { amount } = await paidThenVoided(request);
  await openMovements(page);

  const row = page.getByTestId("movement-row").first();
  await expect(row.getByTestId("movement-netted-status")).toHaveText("Voided");
  await expect(row.getByTestId("movement-status")).not.toContainText("Paid");
  const followUp = row.getByTestId("movement-followup");
  await expect(followUp).toHaveAttribute("data-kind", "PENDING");
  await expect(followUp).toContainText("Already paid out");
  await expect(followUp).toContainText("will be deducted from her next settlement");
  expect(digits((await followUp.innerText()).replace(/^.*?Gs\./s, ""))).toBe(amount);
  // The net of the sale is still zero: what was paid and what is taken back.
  await expect(row.getByTestId("movement-amount")).toHaveText("Gs. 0");
  await expect(row.getByTestId("movement-calc-note")).toHaveText("invoice voided");
});

test("AC2 · al generar la próxima liquidación la reversión entra y la fila dice en cuál se descontó", async ({ page, request }) => {
  const { amount, settlement } = await paidThenVoided(request);
  const next = await generateSettlements(request, w.adminToken, [w.ana.id], tomorrowYmd(), tomorrowYmd());
  expect(next).toHaveLength(1);
  // What she is owed in the next one is reduced by what was paid out and then undone.
  expect(next[0].totalAmount).toBe(-amount);
  await openMovements(page);

  const followUp = page.getByTestId("movement-row").first().getByTestId("movement-followup");
  await expect(followUp).toHaveAttribute("data-kind", "DEDUCTED");
  await expect(followUp).toContainText(`Deducted in settlement #${next[0].id}`);
  expect(next[0].id).not.toBe(settlement.id);
});

test("AC3 · anulada antes de liquidar o dentro de la misma liquidación abierta: se netea adentro y no hay aviso", async ({ page, request }) => {
  const inv = await issueInvoice(request, w.adminToken, [{ serviceId: w.service.id, name: w.service.name, professionalId: w.ana.id }]);
  await entriesOfInvoice(request, w.adminToken, inv.id, 1);
  await generateSettlements(request, w.adminToken, [w.ana.id]); // still a draft
  await voidInvoice(request, w.adminToken, inv.id);
  await entriesOfInvoice(request, w.adminToken, inv.id, 2);
  await openMovements(page);

  const row = page.getByTestId("movement-row").first();
  await expect(row.getByTestId("movement-amount")).toHaveText("Gs. 0");
  await expect(row.getByTestId("movement-followup")).toHaveCount(0);
});

test("AC4 · anulada dentro de su propia liquidación, que luego se pagó: dice «Voided» y que no se pagó, no «Paid» ni «Deducted»", async ({ page, request }) => {
  // Two sales of Ana in the same draft settlement; the first invoice is voided WHILE that settlement is still open.
  const voided = await issueInvoice(request, w.adminToken, [{ serviceId: w.service.id, name: w.service.name, professionalId: w.ana.id }]);
  await entriesOfInvoice(request, w.adminToken, voided.id, 1);
  const kept = await issueInvoice(request, w.adminToken, [{ serviceId: w.service2.id, name: w.service2.name, professionalId: w.ana.id }]);
  await entriesOfInvoice(request, w.adminToken, kept.id, 1);
  const [s] = await generateSettlements(request, w.adminToken, [w.ana.id]);
  await voidInvoice(request, w.adminToken, voided.id);
  await entriesOfInvoice(request, w.adminToken, voided.id, 2);
  await approveSettlementApi(request, w.adminToken, s.id);
  await apiPostJson(request, w.adminToken, `/api/commissions/settlements/${s.id}/pay`, {
    paymentMethod: "CASH",
    paidOn: todayYmd(),
    paymentReference: "",
  });
  await openMovements(page);

  const netted = page.getByTestId("movement-row").filter({ has: page.getByTestId("movement-netted") });
  await expect(netted).toHaveCount(1);
  await expect(netted.getByTestId("movement-netted-status")).toHaveText("Voided");
  await expect(netted.getByTestId("movement-status")).not.toContainText("Paid");
  await expect(netted.getByTestId("movement-netted")).toHaveAttribute("data-settlement", String(s.id));
  await expect(netted.getByTestId("movement-netted")).toContainText(`Voided before settlement #${s.id} was paid`);
  await expect(netted.getByTestId("movement-followup")).toHaveCount(0);
  await expect(netted.getByTestId("movement-amount")).toHaveText("Gs. 0");

  // The sale that stayed is the only one «Paid»: the voided one is not counted as paid money.
  await expect(page.getByTestId("movements-pay-paid")).toContainText("1");
  await page.getByTestId("movements-pay-paid").click();
  await expect(page.getByTestId("movement-row")).toHaveCount(1);
  await expect(page.getByTestId("movement-netted")).toHaveCount(0);
});

