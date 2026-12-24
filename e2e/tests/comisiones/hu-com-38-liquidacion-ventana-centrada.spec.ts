import { expect, test } from "@playwright/test";
import {
  applyChanges,
  approveSettlementApi,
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
 * HU-COM-38 · El detalle de la liquidación se abre en una ventana centrada
 * (requirements/user_stories/HU-COM-38-liquidacion-ventana-centrada.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-38");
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

async function twoDrafts(request: Req) {
  await accrue(request, w.ana.id);
  await accrue(request, w.bea.id);
  return generateSettlements(request, w.adminToken, [w.ana.id, w.bea.id]);
}

async function openLiquidar(page: Parameters<typeof liquidarTab>[0], tab: "DRAFT" | "APPROVED" | "PAID") {
  await loginAdminUi(page, w);
  await openCommissions(page, "settle");
  await liquidarTab(page, tab);
}

test("AC1 · el detalle se abre en una ventana en el centro, con la lista oscurecida detrás y la fila resaltada", async ({ page, request }) => {
  await twoDrafts(request);
  await openLiquidar(page, "DRAFT");
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();

  const dialog = page.getByRole("dialog").first();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("settlement-panel")).toBeVisible();
  const box = (await dialog.boundingBox())!;
  const vp = page.viewportSize()!;
  // Centered: equal space left and right, and not stuck to either edge (it was a side panel).
  expect(Math.abs(box.x + box.width / 2 - vp.width / 2)).toBeLessThan(12);
  expect(box.x).toBeGreaterThan(40);
  expect(box.x + box.width).toBeLessThan(vp.width - 40);
  // The list stays behind, dimmed by the backdrop, and the open row is highlighted.
  await expect(page.getByRole("button", { name: "Close dialog" })).toBeVisible();
  await expect(page.getByTestId("liquidar-row")).toHaveCount(2);
  await expect(liquidarRow(page, w.ana.name)).toHaveAttribute("data-open", "true");
});

test("AC2 · el pie trae «‹ Previous» y «Next ›» con la posición y «Open full screen»; en los extremos se deshabilitan", async ({ page, request }) => {
  await twoDrafts(request);
  await openLiquidar(page, "DRAFT");
  await page.getByTestId("liquidar-row").first().getByTestId("liquidar-row-detail").click();

  const dialog = page.getByRole("dialog").first();
  const prev = dialog.getByTestId("settlement-panel-prev");
  const next = dialog.getByTestId("settlement-panel-next");
  await expect(prev).toHaveText("‹ Previous");
  await expect(next).toHaveText("Next ›");
  await expect(dialog.getByTestId("settlement-panel-position")).toHaveText("1 of 2");
  await expect(dialog.getByTestId("settlement-panel-fullpage")).toHaveText("Open full screen");
  await expect(prev).toBeDisabled();
  await expect(next).toBeEnabled();

  await next.click();
  await expect(dialog.getByTestId("settlement-panel-position")).toHaveText("2 of 2");
  await expect(next).toBeDisabled();
  await expect(prev).toBeEnabled();
});

test("AC3 · las acciones siguen el estado: Approve → Register payment → solo quién y cómo se pagó y el PDF", async ({ page, request }) => {
  const created = await twoDrafts(request);
  const bea = created.find((s) => s.professionalId === w.bea.id)!;
  await approveSettlementApi(request, w.adminToken, bea.id);
  await openLiquidar(page, "DRAFT");

  // To approve: «Approve», no payment yet.
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();
  const dialog = page.getByRole("dialog").first();
  await expect(dialog.getByTestId("settlement-status")).toHaveText("Draft");
  await expect(dialog.getByTestId("settlement-approve")).toBeVisible();
  await expect(dialog.getByTestId("settlement-pay")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // To pay: «Register payment», no «Approve» any more.
  await liquidarTab(page, "APPROVED");
  await liquidarRow(page, w.bea.name).getByTestId("liquidar-row-detail").click();
  await expect(dialog.getByTestId("settlement-status")).toHaveText("Approved");
  await expect(dialog.getByTestId("settlement-pay")).toBeVisible();
  await expect(dialog.getByTestId("settlement-approve")).toHaveCount(0);

  // Paid: neither action; who/how it was paid and the PDF.
  await dialog.getByTestId("settlement-pay").click();
  await page.locator("#pay-method").selectOption("TRANSFER");
  await page.locator("#pay-ref").fill("OP-3838");
  await page.getByTestId("settlement-pay-confirm").click();
  await expect(dialog.getByTestId("settlement-status")).toHaveText("Paid");
  await expect(dialog.getByTestId("settlement-paid-info")).toContainText("OP-3838");
  await expect(dialog.getByTestId("settlement-pay")).toHaveCount(0);
  await expect(dialog.getByTestId("settlement-approve")).toHaveCount(0);
  await expect(dialog.getByTestId("settlement-pdf")).toBeVisible();
});

test("AC4 · se cierra con ✕, con un toque fuera de la ventana y con Esc; la lista queda como estaba", async ({ page, request }) => {
  await twoDrafts(request);
  await openLiquidar(page, "DRAFT");
  const open = () => liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();

  await open();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.getByRole("dialog").first().getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await open();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.getByRole("button", { name: "Close dialog" }).click({ position: { x: 4, y: 4 } });
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await open();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await expect(page).toHaveURL(/\/app\/commissions\/liquidar$/);
  await expect(page.getByTestId("liquidar-tab-DRAFT")).toHaveAttribute("aria-selected", "true");
  await expect(liquidarRow(page, w.ana.name)).toHaveAttribute("data-open", "false");
});

test("AC5 · en el celular la ventana cabe en el ancho, hace scroll por dentro y el pie queda a la vista", async ({ page, request }) => {
  await twoDrafts(request);
  await openLiquidar(page, "DRAFT");
  await page.setViewportSize({ width: 390, height: 844 });
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();

  const dialog = page.getByRole("dialog").first();
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height).toBeLessThanOrEqual(844);
  await expect(dialog.getByTestId("settlement-panel-next")).toBeInViewport();
  await expect(dialog.getByTestId("settlement-panel-prev")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("AC6 · el menú ⋮ de una línea funciona dentro de la ventana: se abre por encima de ella y «Reasignar» abre su diálogo", async ({ page, request }) => {
  await twoDrafts(request);
  await openLiquidar(page, "DRAFT");
  await liquidarRow(page, w.ana.name).getByTestId("liquidar-row-detail").click();

  const dialog = page.getByRole("dialog").first();
  await expect(dialog.getByTestId("settlement-panel")).toBeVisible();
  await dialog.getByTestId("settlement-line").getByRole("button", { name: /actions/i }).first().click(); // the line's ⋮, not the header's (HU-COM-41: one flat table, no day bands)
  // The menu is portalled to the body: it must sit ABOVE the window (it used to open behind it, invisible).
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  const topAtMenu = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('[role="menu"]') !== null,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
  expect(topAtMenu).toBe(true);
  await menu.getByRole("menuitem").first().click();
  await expect(page.getByTestId("reassign-dialog")).toBeVisible();
});
