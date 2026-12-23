import { expect, test } from "@playwright/test";
import {
  applyChanges,
  enableCommissionsGlobally,
  entriesOfInvoice,
  issueInvoice,
  liquidarRow,
  loginAdminUi,
  openCommissions,
  provisionCommissionWorld,
  restoreCommissionsGlobal,
  todayYmd,
  type CommissionWorld,
} from "../../fixtures/commissions";

/**
 * HU-COM-44 · Aviso al generar una liquidación de un período que todavía no terminó
 * (requirements/user_stories/HU-COM-44-aviso-liquidar-periodo-sin-terminar.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-44");
  await applyChanges(request, w.adminToken, [
    { scope: "BASE", value: "NET_OF_TAX" },
    { scope: "DEFAULT_SERVICE", value: "40" },
  ]);
  const inv = await issueInvoice(request, w.adminToken, [
    { serviceId: w.service.id, name: w.service.name, price: 100000, professionalId: w.ana.id },
  ]);
  await entriesOfInvoice(request, w.adminToken, inv.id, 1);
});

/** Liquidar works on the current month: its last day decides whether the period has ended. */
function monthEndYmd(): string {
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(last.getDate())}`;
}

async function openGenerateDialog(page: import("@playwright/test").Page) {
  await loginAdminUi(page, w);
  await openCommissions(page, "settle");
  const row = liquidarRow(page, w.ana.name);
  await expect(row).toHaveAttribute("data-status", "UNSETTLED");
  await row.getByTestId("liquidar-row-generate").click();
  await expect(page.getByTestId("liquidar-confirm")).toBeVisible();
  return row;
}

test("AC1 · AC3 · el diálogo «Generar» avisa que el período no terminó y hasta qué fecha (y no avisa el último día)", async ({ page }) => {
  await openGenerateDialog(page);
  const note = page.getByTestId("future-period-note");
  if (monthEndYmd() > todayYmd()) {
    await expect(note).toBeVisible();
    await expect(note).toContainText("has not ended yet");
    await expect(note).toContainText("Sales made until that date will stay unsettled");
    await expect(note).toContainText("next period");
    await expect(note).toContainText(String(Number(monthEndYmd().slice(8)))); // the last day of the month, as a date
  } else {
    await expect(note).toHaveCount(0); // the last day of the month: the period ends today
  }
});

test("AC2 · el aviso no bloquea: «Generar» sigue activo y crea la liquidación", async ({ page }) => {
  const row = await openGenerateDialog(page);
  await expect(page.getByTestId("liquidar-confirm")).toBeEnabled();
  await page.getByTestId("liquidar-confirm").click();
  await expect(page.getByTestId("liquidar-notice")).toContainText("1 settlement was generated.");
  await expect(row).toHaveAttribute("data-status", "DRAFT");
  await expect(page.getByTestId("future-period-note")).toHaveCount(0); // the dialog is closed
});

test("AC4 · en el celular el aviso cabe en el ancho", async ({ page }) => {
  await loginAdminUi(page, w);
  await openCommissions(page, "settle");
  await page.setViewportSize({ width: 390, height: 844 });
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-generate").click();
  await expect(page.getByTestId("liquidar-confirm")).toBeVisible();
  if (monthEndYmd() > todayYmd()) {
    await expect(page.getByTestId("future-period-note")).toBeVisible();
    const box = await page.getByTestId("future-period-note").boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
