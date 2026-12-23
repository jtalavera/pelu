import { expect, test, type Page } from "@playwright/test";
import { clickIssueInvoiceAndExpectSuccess, pickServiceLine } from "../fixtures/invoice";
import { loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";
import { goToBillingHome, pickInvoiceLineProfessional } from "../fixtures/billing";

/**
 * HU-128 · «Comprobante emitido»: el resumen y las propinas aparecen juntos
 * (requirements/user_stories/HU-128-comprobante-emitido-propinas-juntas.md).
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-128", { commissionsEnabled: false });
});

/** The tips of an invoice answer late (or badly) while everything else answers at once. */
async function slowTips(page: Page, ms: number) {
  await page.route(/\/api\/invoices\/\d+\/tips$/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await new Promise((r) => setTimeout(r, ms));
    return route.continue();
  });
}

async function issueThroughUi(page: Page) {
  await loginAdminUi(page, w);
  await page.goto("/app/billing");
  await goToBillingHome(page);
  await page.getByRole("button", { name: "New Invoice" }).click();
  await page.getByLabel("Search or select client").click();
  await page.getByRole("button", { name: "Occasional client" }).click();
  await page.getByLabel("Client name / business name").fill("Venta Propinas Juntas");
  await pickServiceLine(page, w.service.name, 0);
  await pickInvoiceLineProfessional(page, 0, w.ana.name);
  await clickIssueInvoiceAndExpectSuccess(page);
  await expect(page.getByTestId("billing-invoice-success")).toBeVisible();
}

test("AC1 · AC2 · el total y el bloque «Propinas» aparecen juntos aunque las propinas tarden, y los botones no se mueven", async ({
  page,
}) => {
  await slowTips(page, 1500);
  await issueThroughUi(page);

  const total = page.getByTestId("billing-success-total");
  const tips = page.getByTestId("invoice-tips");
  const pdf = page.getByTestId("billing-success-download-pdf");

  await expect(total).toBeVisible({ timeout: 15_000 });
  // The moment the summary is there the «Propinas» block is there too (before the fix it came ~1.5 s later).
  expect(await tips.count(), "«Propinas» came after the summary").toBe(1);
  await expect(tips).toBeVisible();

  const before = (await pdf.boundingBox())!.y;
  await page.waitForTimeout(1800); // longer than the delay: nothing may arrive late and push the buttons
  expect(Math.abs((await pdf.boundingBox())!.y - before), "the buttons moved").toBeLessThanOrEqual(1);
});

test("AC3 · si falla la lectura de las propinas, la pantalla se ve igual y solo falta el bloque «Propinas»", async ({ page }) => {
  await page.route(/\/api\/invoices\/\d+\/tips$/, (route) =>
    route.request().method() === "GET" ? route.fulfill({ status: 500, body: "{}" }) : route.continue(),
  );
  await issueThroughUi(page);

  await expect(page.getByTestId("billing-success-total")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("billing-success-download-pdf")).toBeVisible();
  await expect(page.getByTestId("invoice-tips")).toHaveCount(0);
});
