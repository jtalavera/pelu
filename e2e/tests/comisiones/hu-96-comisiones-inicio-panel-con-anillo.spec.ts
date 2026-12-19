import { expect, test } from "@playwright/test";
import { apiPostJson } from "../../fixtures/api";
import {
  applyChanges,
  approveSettlementApi,
  assignToGroup,
  createGroup,
  createProfessional,
  enableCommissionsGlobally,
  entriesOfInvoice,
  generateSettlements,
  issueInvoice,
  loginAdminUi,
  openCommissions,
  provisionCommissionWorld,
  restoreCommissionsGlobal,
  todayYmd,
  type CommissionWorld,
} from "../../fixtures/commissions";

/**
 * HU-96 · Comisiones › Inicio: panel con anillo y ranking en tarjetas
 * (requirements/user_stories/HU-96-comisiones-inicio-panel-con-anillo.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-96");
  await applyChanges(request, w.adminToken, [{ scope: "DEFAULT_SERVICE", value: "40" }]);
  const g = await createGroup(request, w.adminToken, "Peluquería");
  await assignToGroup(request, w.adminToken, g.id, [w.service.id, w.service2.id]);
  await applyChanges(request, w.adminToken, [{ scope: "GROUP_RULE", groupId: g.id, value: "40" }]);
});

async function accrue(request: Parameters<typeof issueInvoice>[0], professionalId: number | null) {
  const inv = await issueInvoice(request, w.adminToken, [{ serviceId: w.service.id, name: w.service.name, professionalId }]);
  // A line without a professional accrues nothing (HU-COM-04): there is no entry to wait for.
  if (professionalId !== null) await entriesOfInvoice(request, w.adminToken, inv.id, 1);
}

/** Ana paid (40.000), Bea in draft (40.000), Carla unsettled (40.000) and two without sales. */
async function team(request: Parameters<typeof issueInvoice>[0]) {
  const carla = await createProfessional(request, w.adminToken, "Carla");
  await createProfessional(request, w.adminToken, "Rosa");
  await createProfessional(request, w.adminToken, "Tomás");
  await accrue(request, w.ana.id);
  await accrue(request, w.bea.id);
  await accrue(request, carla.id);
  const [anaS] = await generateSettlements(request, w.adminToken, [w.ana.id]);
  await approveSettlementApi(request, w.adminToken, anaS.id);
  await apiPostJson(request, w.adminToken, `/api/commissions/settlements/${anaS.id}/pay`, {
    paymentMethod: "CASH",
    paidOn: todayYmd(),
    paymentReference: "",
  });
  await generateSettlements(request, w.adminToken, [w.bea.id]);
  return { carla };
}

test("AC1 · anillo con el porcentaje pagado, el total y lo pagado / lo que falta", async ({ page, request }) => {
  await team(request);
  await loginAdminUi(page, w);
  await openCommissions(page);

  await expect(page.getByTestId("home-bar")).toBeVisible();
  await expect(page.getByTestId("home-ring-percent")).toHaveText("33%");
  await expect(page.getByTestId("home-total")).toContainText("120.000");
  await expect(page.getByTestId("home-paid-amount")).toContainText("40.000");
  await expect(page.getByTestId("home-pending-amount")).toContainText("80.000");
});

test("AC2 · los 4 estados con personas y monto, el que toca resaltado y un botón al siguiente paso", async ({ page, request }) => {
  await team(request);
  await loginAdminUi(page, w);
  await openCommissions(page);

  await expect(page.getByTestId("home-steps").locator("li")).toHaveCount(4);
  await expect(page.getByTestId("home-step-UNSETTLED")).toHaveAttribute("data-current", "true");
  await expect(page.getByTestId("home-step-DRAFT")).toHaveAttribute("data-current", "false");
  await expect(page.getByTestId("home-step-UNSETTLED")).toContainText("40.000");
  await expect(page.getByTestId("home-step-PAID")).toContainText("40.000");
  await expect(page.getByTestId("home-cta")).toContainText("Generate settlements");
  expect((await page.getByTestId("home-cta").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByTestId("home-cta").click();
  await expect(page).toHaveURL(/\/app\/commissions\/liquidar\?state=UNSETTLED$/);
});

test("AC3 · «Para revisar» queda a la derecha del anillo en pantallas anchas y debajo en el celular", async ({ page, request }) => {
  await team(request);
  await accrue(request, null); // a sale line without a professional → something to review
  await page.setViewportSize({ width: 1280, height: 900 });
  await loginAdminUi(page, w);
  await openCommissions(page);

  const hero = (await page.getByTestId("home-hero").boundingBox())!;
  const review = (await page.getByTestId("home-review").boundingBox())!;
  expect(review.x).toBeGreaterThan(hero.x + hero.width - 1);

  await page.setViewportSize({ width: 390, height: 844 });
  const heroM = (await page.getByTestId("home-hero").boundingBox())!;
  const reviewM = (await page.getByTestId("home-review").boundingBox())!;
  expect(reviewM.y).toBeGreaterThan(heroM.y + heroM.height - 1);
});

test("AC4 · la tarjeta de equipo cuenta activas, con comisiones y sin movimientos", async ({ page, request }) => {
  await team(request);
  await loginAdminUi(page, w);
  await openCommissions(page);

  await expect(page.getByTestId("home-team-counts")).toHaveText("5 active professionals · 3 with commissions · 2 without movements");
});

test("AC5 · ranking en tarjetas de mayor a menor monto y las sin movimientos en una línea", async ({ page, request }) => {
  const { carla } = await team(request);
  await accrue(request, carla.id); // Carla now has the most money: 80.000 vs 40.000
  await loginAdminUi(page, w);
  await openCommissions(page);

  const rows = page.getByTestId("home-team-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Carla", { ignoreCase: true });
  await expect(rows.first().getByTestId("home-team-amount")).toContainText("80.000");
  await expect(page.getByTestId("home-team-none")).toContainText("Rosa", { ignoreCase: true });
  await expect(page.getByTestId("home-team-none")).toContainText("Tomás", { ignoreCase: true });
  await page.getByTestId("home-team-none-link").click();
  await expect(page).toHaveURL(/\/app\/commissions\/liquidar\?state=NONE$/);
});

test("AC6 · en el celular no hay scroll horizontal, los botones miden 44 px y se ve en tema oscuro", async ({ page, request }) => {
  await team(request);
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAdminUi(page, w);
  await page.goto("/app/commissions");
  await expect(page.getByTestId("home-hero")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  expect((await page.getByTestId("home-cta").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await page.getByTestId("home-team-none-link").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.locator("html")).toHaveClass(/dark/);
});
