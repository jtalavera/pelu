import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  authHeaders,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  type SeededSalon,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";

/**
 * HU-134 · Registro técnico por categoría: franja siempre a la vista + ventana «Asignar plantillas»
 * (requirements/user_stories/HU-134-registro-tecnico-franja-y-ventana.md).
 */
test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAG = "TECHNICAL_RECORD";
const TEMPLATES = `${API_BASE}/api/settings/technical-templates`;

test.describe("HU-134 · plantillas del registro técnico", () => {
  let admin: string;
  let salon: SeededSalon;
  let suggested: { id: number };

  const put = (request: APIRequestContext, data: unknown) => request.put(TEMPLATES, { headers: authHeaders(admin), data });

  test.beforeAll(async ({ request }) => {
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    admin = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, admin);
    suggested = await apiPostJson<{ id: number }>(request, admin, "/api/service-categories", {
      name: `Coloración HU134 ${Date.now()}`,
      accentKey: "stone",
    });
    const res = await put(request, {
      assignments: [
        { categoryId: salon.categoryId, template: "COLOR" },
        { categoryId: suggested.id, template: null },
      ],
      warnBeforeCharge: false,
    });
    expect(res.status(), await res.text()).toBe(200);
  });

  test.afterAll(async ({ request }) => {
    await put(request, {
      assignments: [
        { categoryId: salon.categoryId, template: null },
        { categoryId: suggested.id, template: null },
      ],
      warnBeforeCharge: false,
    });
    await setGlobalFlag(request, FLAG, false);
  });

  async function openServices(page: import("@playwright/test").Page) {
    await loginAsDemo(page);
    await page.goto("/app/catalog?view=services");
    await expect(page.getByTestId("technical-templates")).toBeVisible({ timeout: 20_000 });
  }

  test("AC1 · la franja está arriba de la lista de servicios y dice cuántas categorías tienen plantilla", async ({ page }) => {
    await openServices(page);
    const strip = page.getByTestId("technical-templates");
    const list = page.getByTestId("catalog-items-list");
    await expect(list).toBeVisible();
    const [s, l] = await Promise.all([strip.boundingBox(), list.boundingBox()]);
    expect(s!.y + s!.height, "the strip comes before the list, not after it").toBeLessThanOrEqual(l!.y);
    await expect(strip).toContainText("Technical record by category");
    await expect(page.getByTestId("technical-templates-summary")).toContainText(/\d+ of \d+ categories have a template/);
    await expect(page.getByTestId("technical-templates-open")).toHaveText("Assign templates");
    await expect(page.getByTestId("technical-templates-dialog")).toHaveCount(0);
  });

  test("AC2 · «Asignar plantillas» abre una ventana con todas las categorías, la sugerida y el aviso antes de cobrar", async ({ page }) => {
    await openServices(page);
    await page.getByTestId("technical-templates-open").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("technical-templates-dialog")).toBeVisible();
    await expect(page.getByTestId(`technical-template-row-${salon.categoryId}`)).toBeVisible();
    await expect(page.getByTestId(`technical-template-select-${salon.categoryId}`)).toHaveValue("COLOR");
    await expect(page.getByTestId(`technical-template-accept-${suggested.id}`)).toBeVisible();
    await expect(page.getByTestId("technical-warn-switch")).toBeVisible();
    await expect(page.getByTestId("technical-templates-save")).toBeDisabled(); // nothing changed yet
  });

  test("AC3 · guardar cierra la ventana, avisa «Plantillas guardadas» y la franja cuenta una categoría más", async ({ page }) => {
    await openServices(page);
    const before = await page.getByTestId("technical-templates-summary").innerText();
    const count = (txt: string) => Number(/(\d+) of \d+ categories/.exec(txt)?.[1]);
    await page.getByTestId("technical-templates-open").click();
    await page.getByTestId(`technical-template-accept-${suggested.id}`).click();
    await expect(page.getByTestId(`technical-template-select-${suggested.id}`)).toHaveValue("COLOR");
    await page.getByTestId("technical-templates-save").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("technical-templates-saved")).toBeVisible();
    await expect.poll(async () => count(await page.getByTestId("technical-templates-summary").innerText())).toBe(count(before) + 1);

    await page.reload();
    await page.getByTestId("technical-templates-open").click();
    await expect(page.getByTestId(`technical-template-select-${suggested.id}`)).toHaveValue("COLOR");
  });

  test("AC4 · cerrar o cancelar descarta lo elegido sin guardar", async ({ page, request }) => {
    await put(request, { assignments: [{ categoryId: suggested.id, template: null }], warnBeforeCharge: false });
    await openServices(page);
    await page.getByTestId("technical-templates-open").click();
    await page.getByTestId(`technical-template-select-${suggested.id}`).selectOption("COLOR");
    await page.getByTestId("technical-templates-cancel").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("technical-templates-saved")).toHaveCount(0);

    await page.getByTestId("technical-templates-open").click();
    await expect(page.getByTestId(`technical-template-select-${suggested.id}`)).toHaveValue("");
    await page.getByTestId(`technical-template-select-${suggested.id}`).selectOption("COLOR");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const res = await request.get(TEMPLATES, { headers: authHeaders(admin) });
    const view = (await res.json()) as { categories: Array<{ id: number; template: string | null }> };
    expect(view.categories.find((c) => c.id === suggested.id)?.template).toBeNull();
  });

  test("AC5 · en el celular la franja y el botón caben y se tocan con el dedo", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openServices(page);
    const open = page.getByTestId("technical-templates-open");
    const box = await open.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await open.click();
    await expect(page.getByTestId("technical-templates-dialog")).toBeVisible();
    await expect(page.getByTestId("technical-templates-save")).toBeVisible();
  });

  test("AC6 · sin la función «Registro técnico» activa no hay franja", async ({ page, request }) => {
    await setGlobalFlag(request, FLAG, false);
    try {
      await loginAsDemo(page);
      await page.goto("/app/catalog?view=services");
      await expect(page.getByTestId("catalog-items-list")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("technical-templates")).toHaveCount(0);
    } finally {
      await setGlobalFlag(request, FLAG, true);
    }
  });
});
