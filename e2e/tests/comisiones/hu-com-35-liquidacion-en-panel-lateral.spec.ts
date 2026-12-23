import { expect, test } from "@playwright/test";
import {
  applyChanges,
  assignToGroup,
  createGroup,
  enableCommissionsGlobally,
  entriesOfInvoice,
  generateSettlements,
  issueInvoice,
  liquidarRow,
  liquidarTab,
  loginAdminUi,
  openCommissions,
  provisionCommissionWorld,
  restoreCommissionsGlobal,
  type CommissionWorld,
} from "../../fixtures/commissions";

/**
 * HU-COM-35 · La liquidación se abre sin salir de la lista (panel lateral; desde HU-COM-38 es una ventana centrada: el
 * comportamiento es el mismo, ver hu-com-38-liquidacion-ventana-centrada.spec.ts).
 * (requirements/user_stories/HU-COM-35-liquidacion-en-panel-lateral.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-35");
  await applyChanges(request, w.adminToken, [{ scope: "DEFAULT_SERVICE", value: "40" }]);
  const g = await createGroup(request, w.adminToken, "Peluquería");
  await assignToGroup(request, w.adminToken, g.id, [w.service.id, w.service2.id]);
  await applyChanges(request, w.adminToken, [
    { scope: "GROUP_RULE", groupId: g.id, professionalId: w.ana.id, value: "40" },
    { scope: "GROUP_RULE", groupId: g.id, professionalId: w.bea.id, value: "40" },
  ]);
});

type Req = Parameters<typeof issueInvoice>[0];

async function accrue(request: Req, professionalId: number) {
  const inv = await issueInvoice(request, w.adminToken, [{ serviceId: w.service.id, name: w.service.name, professionalId }]);
  await entriesOfInvoice(request, w.adminToken, inv.id, 1);
}

/** Two drafts (Ana and Bea) and the Liquidar › «To approve» tab open. */
async function twoDrafts(page: Parameters<typeof liquidarTab>[0], request: Req) {
  await accrue(request, w.ana.id);
  await accrue(request, w.bea.id);
  const created = await generateSettlements(request, w.adminToken, [w.ana.id, w.bea.id]);
  await loginAdminUi(page, w);
  await openCommissions(page, "settle");
  await liquidarTab(page, "DRAFT");
  return created;
}

test("AC1 · tocar una liquidación la abre en una ventana, con la lista detrás y la fila resaltada", async ({ page, request }) => {
  const created = await twoDrafts(page, request);
  const ana = created.find((s) => s.professionalId === w.ana.id)!;
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();

  const panel = page.getByTestId("settlement-panel");
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/app/commissions/liquidar\\?settlement=${ana.id}$`));
  await expect(panel.getByTestId("settlement-line")).toHaveCount(1);
  await expect(panel.getByTestId("settlement-total")).toContainText("Gs.");
  await expect(panel.getByTestId("settlement-approve")).toBeVisible();
  // The window carries the professional's name as its title and the list stays behind it.
  await expect(page.getByRole("dialog").first()).toContainText(w.ana.name);
  await expect(page.getByTestId("liquidar-row")).toHaveCount(2);
  await expect(liquidarRow(page, w.ana.name)).toHaveAttribute("data-open", "true");
  await expect(liquidarRow(page, w.bea.name)).toHaveAttribute("data-open", "false");
});

test("AC2 · el encabezado aparece al instante con lo que ya sabe la lista y solo las líneas esperan", async ({ page, request }) => {
  await twoDrafts(page, request);
  const amount = (await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-amount").innerText()).trim();
  // The server answers slowly: the header must not wait for it.
  await page.route(/\/api\/commissions\/settlements\/\d+$/, async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue();
  });
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();

  const panel = page.getByTestId("settlement-panel");
  await expect(panel.getByTestId("settlement-skeleton")).toBeVisible();
  await expect(panel.getByTestId("settlement-total")).toHaveText(amount);
  await expect(panel.getByTestId("settlement-status")).toHaveText("Draft");
  await expect(panel.getByTestId("settlement-line")).toHaveCount(0);
  await expect(panel.getByTestId("settlement-line")).toHaveCount(1, { timeout: 10_000 });
  await expect(panel.getByTestId("settlement-skeleton")).toHaveCount(0);
});

test("AC3 · las flechas ‹ › pasan a la liquidación anterior o siguiente de la pestaña, con su posición", async ({ page, request }) => {
  await twoDrafts(page, request);
  const names = await page.getByTestId("liquidar-row").locator("[data-testid=liquidar-row-detail]").count();
  expect(names).toBe(2);
  const first = page.getByTestId("liquidar-row").first();
  const firstName = (await first.getAttribute("data-professional"))!;
  const secondName = (await page.getByTestId("liquidar-row").nth(1).getAttribute("data-professional"))!;
  await first.getByTestId("liquidar-row-detail").click();

  const panel = page.getByTestId("settlement-panel");
  await expect(page.getByTestId("settlement-panel-position")).toHaveText("1 of 2");
  await expect(page.getByTestId("settlement-panel-prev")).toBeDisabled();
  await expect(page.getByRole("dialog").first()).toContainText(firstName);

  await page.getByTestId("settlement-panel-next").click();
  await expect(page.getByTestId("settlement-panel-position")).toHaveText("2 of 2");
  await expect(page.getByTestId("settlement-panel-next")).toBeDisabled();
  await expect(page.getByRole("dialog").first()).toContainText(secondName);
  await expect(page.getByTestId("liquidar-row").nth(1)).toHaveAttribute("data-open", "true");
  await expect(page.getByTestId("liquidar-row").first()).toHaveAttribute("data-open", "false");
  // Never the lines of the other professional while the new ones arrive.
  await expect(panel.getByTestId("settlement-line")).toHaveCount(1);

  await page.getByTestId("settlement-panel-prev").click();
  await expect(page.getByTestId("settlement-panel-position")).toHaveText("1 of 2");
  await expect(page.getByRole("dialog").first()).toContainText(firstName);
});

test("AC4 · el panel se cierra con ✕, con Esc y con «atrás» del navegador, y la lista queda como estaba", async ({ page, request }) => {
  await twoDrafts(page, request);
  const open = () => liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();

  await open();
  await expect(page.getByTestId("settlement-panel")).toBeVisible();
  await page.getByRole("dialog").first().getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("settlement-panel")).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/commissions\/liquidar$/);
  await expect(page.getByTestId("liquidar-tab-DRAFT")).toHaveAttribute("aria-selected", "true");

  await open();
  await expect(page.getByTestId("settlement-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settlement-panel")).toHaveCount(0);

  await open();
  await expect(page.getByTestId("settlement-panel")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("settlement-panel")).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/commissions\/liquidar$/);
  await expect(liquidarRow(page, w.ana.name)).toHaveAttribute("data-open", "false");
});

test("AC5 · lo que se hace en el panel se refleja en la lista: al aprobar, la fila pasa a «Para pagar»", async ({ page, request }) => {
  await twoDrafts(page, request);
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();
  const panel = page.getByTestId("settlement-panel");
  await panel.getByTestId("settlement-approve").click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Approve" }).click();

  await expect(panel.getByTestId("settlement-status")).toHaveText("Approved");
  await expect(panel.getByTestId("settlement-pay")).toBeVisible();
  // The list follows: the open tab is now «To pay» with her row highlighted, and the counts moved.
  await expect(page.getByTestId("liquidar-tab-APPROVED")).toHaveAttribute("aria-selected", "true");
  await expect(liquidarRow(page, w.ana.name)).toHaveAttribute("data-open", "true");
  await expect(page.getByTestId("liquidar-tab-APPROVED-count")).toHaveText("1");
  await expect(page.getByTestId("liquidar-tab-DRAFT-count")).toHaveText("1");
});

test("AC6 · la dirección con ?settlement abre el panel al cargar, y «Abrir en pantalla completa» lleva a la página de siempre", async ({ page, request }) => {
  const created = await twoDrafts(page, request);
  const ana = created.find((s) => s.professionalId === w.ana.id)!;
  await page.goto(`/app/commissions/liquidar?settlement=${ana.id}`);
  const panel = page.getByTestId("settlement-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("settlement-line")).toHaveCount(1);

  await page.getByTestId("settlement-panel-fullpage").click();
  await expect(page).toHaveURL(new RegExp(`/app/commissions/settlements/${ana.id}$`));
  await expect(page.getByTestId("settlement-back")).toBeVisible();
  await expect(page.getByTestId("settlement-panel")).toHaveCount(0);
  await expect(page.getByTestId("settlement-line")).toHaveCount(1);
});
