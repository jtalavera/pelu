import { expect, test } from "@playwright/test";
import {
  applyChanges,
  assignToGroup,
  createGroup,
  enableCommissionsGlobally,
  loginAdminUi,
  openCommissions,
  provisionCommissionWorld,
  restoreCommissionsGlobal,
  type CommissionWorld,
} from "../../fixtures/commissions";

/**
 * HU-COM-37 · Configurar se lee como pasos en orden (línea de tiempo), con los valores a la vista y
 * la edición en el lugar (requirements/user_stories/HU-COM-37-configurar-pasos-en-orden.md).
 */
let w: CommissionWorld;

test.beforeAll(async ({ request }) => {
  await enableCommissionsGlobally(request);
});

test.afterAll(async ({ request }) => {
  await restoreCommissionsGlobal(request);
});

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "HU-COM-37");
  await applyChanges(request, w.adminToken, [{ scope: "DEFAULT_SERVICE", value: "40" }]);
});

/** Two groups, only one with its %: step 2 is pending. */
async function halfSetUp(request: Parameters<typeof createGroup>[0]) {
  const g = await createGroup(request, w.adminToken, "Peluquería");
  await assignToGroup(request, w.adminToken, g.id, [w.service.id]);
  const manos = await createGroup(request, w.adminToken, "Manos");
  await assignToGroup(request, w.adminToken, manos.id, [w.service2.id]);
  await applyChanges(request, w.adminToken, [{ scope: "GROUP_RULE", groupId: g.id, value: "40" }]);
  return { manosId: manos.id };
}

/** Every service in a group that has its %: nothing is pending. */
async function fullySetUp(request: Parameters<typeof createGroup>[0]) {
  const g = await createGroup(request, w.adminToken, "Peluquería");
  await assignToGroup(request, w.adminToken, g.id, [w.service.id, w.service2.id]);
  await applyChanges(request, w.adminToken, [{ scope: "GROUP_RULE", groupId: g.id, value: "40" }]);
}

const step = (page: import("@playwright/test").Page, n: number) => page.getByTestId(`config-step-${n}`);
const toggle = (page: import("@playwright/test").Page, n: number) => page.getByTestId(`config-step-${n}-toggle`);

test("AC1 · los pasos van en una línea de tiempo con «Paso n de 3» y el tercero es opcional", async ({ page, request }) => {
  await halfSetUp(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");

  await expect(page.getByTestId("config-step-1-eyebrow")).toHaveText("Step 1 of 3");
  await expect(page.getByTestId("config-step-2-eyebrow")).toHaveText("Step 2 of 3");
  await expect(page.getByTestId("config-step-3-eyebrow")).toHaveText("Step 3 of 3 · optional");
  await expect(page.getByTestId("config-step-1-line")).toBeVisible();
  await expect(page.getByTestId("config-step-2-line")).toBeVisible();
  await expect(page.getByTestId("config-step-3-line")).toHaveCount(0);
  // The line after a done step is green; after the pending one it is neutral.
  await expect(page.getByTestId("config-step-1-line")).toHaveClass(/bg-success/);
  await expect(page.getByTestId("config-step-2-line")).not.toHaveClass(/bg-success/);
});

test("AC2 · con el paso plegado se ven sus valores: base y periodicidad, el % de cada grupo y la retención", async ({ page, request }) => {
  await halfSetUp(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");

  // Step 1 is folded: its values are there without opening it.
  await expect(toggle(page, 1)).toHaveAttribute("aria-expanded", "false");
  const v1 = page.getByTestId("config-step-1-values");
  await expect(v1).toContainText("Excluding VAT");
  await expect(v1).toContainText("Monthly");
  // Step 3 shows retention and the destination of the product cost.
  await expect(page.getByTestId("config-step-3-values")).toBeVisible();

  // Step 2 is open (pending) and has no folded values; folding it shows one chip per group.
  await toggle(page, 2).click();
  await expect(toggle(page, 2)).toHaveAttribute("aria-expanded", "false");
  const chips = page.getByTestId("config-step-2-chip");
  await expect(chips).toHaveCount(2);
  await expect(chips.filter({ hasText: "Peluquería" })).toContainText("40 %");
  await expect(chips.filter({ hasText: "Peluquería" })).toHaveAttribute("data-missing", "false");
  await expect(chips.filter({ hasText: "Manos" })).toContainText("No %");
  await expect(chips.filter({ hasText: "Manos" })).toHaveAttribute("data-missing", "true");
});

test("AC3 · «Editar» abre un paso hecho en el lugar: queda «Editando» y los otros se atenúan", async ({ page, request }) => {
  await fullySetUp(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");

  await expect(step(page, 1)).toHaveAttribute("data-editing", "false");
  await expect(page.getByTestId("config-step-1-edit")).toBeVisible();
  await toggle(page, 1).click();
  await expect(step(page, 1)).toHaveAttribute("data-editing", "true");
  await expect(page.getByTestId("config-step-1-editing")).toHaveText("Editing");
  await expect(page.getByTestId("commission-setting-BASE")).toBeVisible();
  await expect(page.getByTestId("config-step-2-card")).toHaveClass(/opacity-55/);
  await expect(page.getByTestId("config-step-3-card")).toHaveClass(/opacity-55/);
  await expect(page.getByTestId("config-step-1-card")).not.toHaveClass(/opacity-55/);
});

test("AC3b · un paso pendiente se completa: no tiene «Editando» ni pie de «Cerrar», y los demás no se atenúan", async ({ page, request }) => {
  await halfSetUp(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");

  await expect(toggle(page, 2)).toHaveAttribute("aria-expanded", "true");
  await expect(step(page, 2)).toHaveAttribute("data-tone", "pending");
  await expect(page.getByTestId("config-step-2-editing")).toHaveCount(0);
  await expect(page.getByTestId("config-step-2-footer")).toHaveCount(0);
  await toggle(page, 1).click();
  await expect(page.getByTestId("config-step-1-card")).not.toHaveClass(/opacity-55/);
  await expect(page.getByTestId("config-step-2-card")).not.toHaveClass(/opacity-55/);
});

test("AC4 · «Cerrar» pliega el paso y «Seguir al paso 2» abre el siguiente; el último solo tiene «Cerrar»", async ({ page, request }) => {
  await fullySetUp(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");

  await toggle(page, 1).click();
  await page.getByTestId("config-step-1-close").click();
  await expect(toggle(page, 1)).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("config-step-2-card")).not.toHaveClass(/opacity-55/);

  await toggle(page, 1).click();
  await page.getByTestId("config-step-1-next").click();
  await expect(toggle(page, 1)).toHaveAttribute("aria-expanded", "false");
  await expect(toggle(page, 2)).toHaveAttribute("aria-expanded", "true");

  await toggle(page, 3).click();
  await expect(page.getByTestId("config-step-3-close")).toBeVisible();
  await expect(page.getByTestId("config-step-3-next")).toHaveCount(0);
});

test("AC5 · con los pasos obligatorios completos aparece «Todo listo» con el acceso a Liquidar; con uno pendiente no", async ({ page, request }) => {
  const { manosId } = await halfSetUp(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");
  await expect(page.getByTestId("config-ready")).toHaveCount(0);

  await applyChanges(request, w.adminToken, [{ scope: "GROUP_RULE", groupId: manosId, value: "30" }]);
  await page.reload();
  await expect(page.getByTestId("config-ready")).toContainText("All set");
  await page.getByTestId("config-ready-cta").click();
  await expect(page).toHaveURL(/\/app\/commissions\/liquidar/);
});

test("AC6 · cambiar un valor en el paso abierto sigue pidiendo cómo aplicarlo y los valores a la vista se actualizan", async ({
  page,
  request,
}) => {
  await fullySetUp(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");

  await toggle(page, 1).click();
  await page.getByTestId("commission-setting-change-BASE").click();
  await page.getByTestId("commission-base-TAX_INCLUDED").check();
  await page.getByTestId("commission-setting-save").click();
  await expect(page.getByTestId("commission-apply-mode-IMMEDIATE")).toBeVisible();
  await page.getByTestId("commission-apply-mode-IMMEDIATE").check();
  await page.getByTestId("commission-apply-confirm").click();
  await expect(step(page, 1)).toHaveAttribute("data-editing", "true");
  await page.getByTestId("config-step-1-close").click();
  await expect(page.getByTestId("config-step-1-values")).toContainText("Including VAT");
});

test("AC7 · en celular la línea de tiempo cabe sin scroll horizontal", async ({ page, request }) => {
  await fullySetUp(request);
  await loginAdminUi(page, w);
  await openCommissions(page, "setup");
  await page.setViewportSize({ width: 390, height: 844 }); // the same page, now as on a phone

  await expect(step(page, 3)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  for (const n of [1, 2, 3]) {
    const box = await toggle(page, n).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});
