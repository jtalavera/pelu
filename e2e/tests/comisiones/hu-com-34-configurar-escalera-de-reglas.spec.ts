import { expect, test } from "@playwright/test";
import {
  applyChanges,
  assignToGroup,
  createCatalogItem,
  createGroup,
  createProfessional,
  enableCommissionsGlobally,
  loginAdminUi,
  openCommissions,
  openSetupStep,
  provisionCommissionWorld,
  restoreCommissionsGlobal,
  type CommissionWorld,
} from "../../fixtures/commissions";

/**
 * HU-COM-34 · Configurar › «Cuánto paga cada cosa»: las tres capas (grupo → servicio → profesional) y «Probá un caso»
 * (requirements/user_stories/HU-COM-34-configurar-escalera-de-reglas.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-34");
  await applyChanges(request, w.adminToken, [{ scope: "BASE", value: "TAX_INCLUDED" }]);
});

/** Alisado 40 % (mediano, largo con 30 % propio y Gaby al 50 %), Color sin %, «Baño de crema» sin grupo. General 10 %. */
async function salon(request: Parameters<typeof createGroup>[0]) {
  const t = w.adminToken;
  const gaby = await createProfessional(request, t, "Gaby");
  const alisado = await createGroup(request, t, "Alisado");
  const color = await createGroup(request, t, "Color");
  const mediano = await createCatalogItem(request, t, w, "Alisado mediano");
  const largo = await createCatalogItem(request, t, w, "Alisado largo");
  const raiz = await createCatalogItem(request, t, w, "Color raíz");
  const bano = await createCatalogItem(request, t, w, "Baño de crema");
  await assignToGroup(request, t, alisado.id, [mediano.id, largo.id]);
  await assignToGroup(request, t, color.id, [raiz.id]);
  await applyChanges(request, t, [
    { scope: "DEFAULT_SERVICE", value: "10" },
    { scope: "GROUP_RULE", groupId: alisado.id, value: "40" },
    { scope: "RULE", serviceId: largo.id, value: "30" },
    { scope: "RULE", serviceId: largo.id, professionalId: gaby.id, value: "50" },
  ]);
  return { gaby, alisado, color, mediano, largo, raiz, bano };
}

test("AC1 · el paso 2 se llama «Cuánto paga cada cosa» y muestra las tres capas con cuántas reglas tiene cada una", async ({ page, request }) => {
  await salon(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");
  await openSetupStep(page, 2);

  await expect(page.getByTestId("config-step-2")).toContainText("What each thing pays");
  await expect(page.getByTestId("config-ladder")).toContainText("the last rule that applies wins");
  await expect(page.getByTestId("config-ladder-group-count")).toHaveText("2 groups");
  await expect(page.getByTestId("config-group-chip")).toHaveText(["Alisado 40 %", "Color No %"]);
  await expect(page.getByTestId("config-ladder-service-count")).toHaveText("1 service");
  await expect(page.getByTestId("config-ladder-service-row")).toContainText("Alisado largo");
  await expect(page.getByTestId("config-ladder-service-row")).toContainText("30 %");
  await expect(page.getByTestId("config-ladder-pro-count")).toHaveText("1 case");
  await expect(page.getByTestId("config-ladder-pro-row")).toContainText("GABY · Alisado largo");
  await expect(page.getByTestId("config-ladder-pro-row")).toContainText("50 %");
});

test("AC2 · «Probá un caso» dice cuánto cobra y qué regla decide, y cambia al elegir otro servicio o profesional", async ({ page, request }) => {
  await salon(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");
  await openSetupStep(page, 2);

  const result = page.getByTestId("config-tester-result");
  // It starts on a service where somebody is paid differently: Gaby on «Alisado largo».
  await expect(page.getByTestId("config-tester-service")).toHaveValue(/\d+/);
  await expect(result).toHaveAttribute("data-layer", "PROFESSIONAL");
  await expect(page.getByTestId("config-tester-pays")).toHaveText("Earns 50 %");
  await expect(page.getByTestId("config-tester-why")).toHaveText("GABY is paid differently on this service.");
  await expect(page.getByTestId("config-tester-step-PROFESSIONAL")).toHaveAttribute("data-winner", "true");
  await expect(page.getByTestId("config-tester-step-GENERAL")).toContainText("General 10 %");

  // Anyone without a rule of her own: the service's own %.
  await page.getByTestId("config-tester-pro").selectOption({ label: "Anyone (no rule of her own)" });
  await expect(result).toHaveAttribute("data-layer", "SERVICE");
  await expect(page.getByTestId("config-tester-pays")).toHaveText("Earns 30 %");

  // A service of the group without its own %: the group's.
  await page.getByTestId("config-tester-service").selectOption({ label: "Alisado mediano" });
  await expect(result).toHaveAttribute("data-layer", "GROUP");
  await expect(page.getByTestId("config-tester-pays")).toHaveText("Earns 40 %");
  await expect(page.getByTestId("config-tester-why")).toHaveText("It pays the % of the group Alisado.");

  // A group without a % does not count; neither does a service without a group: the general %.
  await page.getByTestId("config-tester-service").selectOption({ label: "Color raíz" });
  await expect(result).toHaveAttribute("data-layer", "GENERAL");
  await expect(page.getByTestId("config-tester-pays")).toHaveText("Earns 10 %");
  await page.getByTestId("config-tester-service").selectOption({ label: "Baño de crema" });
  await expect(page.getByTestId("config-tester-why")).toHaveText("There is no other rule: it pays the general %.");
});

test("AC3 · cada capa tiene su botón «Ver y agregar» y el atajo de poner los %", async ({ page, request }) => {
  await salon(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");
  await openSetupStep(page, 2);

  await expect(page.getByTestId("config-ladder-service").getByRole("link", { name: "See and add" })).toBeVisible();
  await page.getByTestId("config-exceptions-link").click();
  await expect(page).toHaveURL(/\/configurar\/grupos\?tab=exceptions$/);
  await expect(page.getByTestId("commissions-exceptions")).toBeVisible();

  await page.getByTestId("config-back").click();
  await openSetupStep(page, 2);
  await page.getByTestId("config-pro-rules-link").click();
  await expect(page).toHaveURL(/\/app\/commissions\/equipo$/);
  await expect(page.getByTestId("team-card").filter({ hasText: "GABY" })).toBeVisible();

  await page.getByTestId("commissions-nav-setup").click();
  await openSetupStep(page, 2);
  await page.getByTestId("config-step-2-link").click();
  await expect(page).toHaveURL(/\/configurar\/comisiones$/);
});

test("AC4 · ya no hay un recuadro de excepciones al final: solo los cambios programados y el historial", async ({ page, request }) => {
  const s = await salon(request);
  await applyChanges(request, w.adminToken, [{ scope: "GROUP_RULE", groupId: s.alisado.id, value: "45" }], "NEXT_PERIOD");
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");

  await expect(page.getByText("Exceptions by service or product")).toHaveCount(0);
  await expect(page.getByTestId("config-exceptions-summary")).toHaveText("1 scheduled change");
  await page.getByTestId("config-advanced-link").click();
  await expect(page.getByTestId("commissions-advanced")).toBeVisible();
});

test("AC5 · el costo de producto se señala: va en «Más opciones» al cambiar un %", async ({ page, request }) => {
  await salon(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");
  await openSetupStep(page, 2);
  await expect(page.getByTestId("config-ladder-cost-hint")).toContainText("product cost");
  await expect(page.getByTestId("config-ladder-cost-hint")).toContainText("More options");

  await page.getByTestId("config-step-2-link").click();
  await expect(page.getByTestId("commission-rates")).toBeVisible();
});

test("AC6 · lo que se cambia aparece al volver: un grupo sin % y su probador se actualizan", async ({ page, request }) => {
  const s = await salon(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");
  await openSetupStep(page, 2);
  await page.getByTestId("config-tester-service").selectOption({ label: "Color raíz" });
  await page.getByTestId("config-tester-pro").selectOption({ label: "Anyone (no rule of her own)" });
  await expect(page.getByTestId("config-tester-pays")).toHaveText("Earns 10 %");

  await applyChanges(request, w.adminToken, [{ scope: "GROUP_RULE", groupId: s.color.id, value: "35" }]);
  await page.reload();
  await openSetupStep(page, 2);
  await expect(page.getByTestId("config-group-chip")).toHaveText(["Alisado 40 %", "Color 35 %"]);
  await page.getByTestId("config-tester-service").selectOption({ label: "Color raíz" });
  await page.getByTestId("config-tester-pro").selectOption({ label: "Anyone (no rule of her own)" });
  await expect(page.getByTestId("config-tester-pays")).toHaveText("Earns 35 %");
  await expect(page.getByTestId("config-tester-why")).toHaveText("It pays the % of the group Color.");
});
