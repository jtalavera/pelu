import { expect, test } from "@playwright/test";

import { API_BASE, authHeaders, createAppointmentApi, loginAsDemoApi, seedCategoryServiceProfessional, seedClient } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";

/**
 * HU-135 · La ficha técnica queda solo con color y registro técnico: se quitan las alergias y el test de parche
 * (requirements/user_stories/HU-135-quitar-alergias-y-test-de-parche.md).
 */
test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAGS = ["TECHNICAL_RECORD", "GUIDED_TOUR"];

test.describe("HU-135 · sin alergias ni test de parche", () => {
  let admin: string;
  let client: { id: number };

  test.beforeAll(async ({ request }) => {
    for (const flag of FLAGS) {
      await setGlobalFlag(request, flag, true);
      await setTenantFlag(request, TENANT_ID, flag, true);
    }
    admin = await loginAsDemoApi(request);
    client = await seedClient(request, admin, `E2E HU135 ${Date.now()}`);
  });

  test.afterAll(async ({ request }) => {
    await setGlobalFlag(request, "TECHNICAL_RECORD", false);
    await setGlobalFlag(request, "GUIDED_TOUR", false);
  });

  test("AC1 · la ficha técnica de la clienta tiene notas, fórmula de color e historial, y nada de alergias", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto(`/app/clients/${client.id}/technical-sheet`);
    const sheet = page.getByTestId("client-technical-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel("Notes")).toBeVisible();
    await expect(page.getByText(/allerg/i)).toHaveCount(0);
    await expect(page.getByText(/patch test/i)).toHaveCount(0);
    await expect(page.locator("[data-tour='technical-sheet-health']")).toHaveCount(0);
  });

  test("AC2 · Catálogo › Servicios ya no tiene los ajustes del test de parche, pero conserva las plantillas", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/catalog?view=services");
    await expect(page.getByTestId("catalog-items-list")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("technical-templates")).toBeVisible();
    await expect(page.getByText(/patch test/i)).toHaveCount(0);
    await expect(page.getByText(/allerg/i)).toHaveCount(0);
  });

  test("AC3 · las pantallas de alergias, test de parche y alertas ya no existen en el servidor", async ({ request }) => {
    const base = `${API_BASE}/api/clients/${client.id}`;
    for (const [method, url] of [
      ["get", `${base}/allergies`],
      ["get", `${base}/patch-tests`],
      ["get", `${base}/alerts`],
      ["get", `${API_BASE}/api/settings/patch-tests`],
    ] as const) {
      const res = await request[method](url, { headers: authHeaders(admin) });
      // An unknown path answers 403 (default deny) or 404: what matters is that it is not served any more.
      expect([403, 404], `${method} ${url} → ${res.status()}`).toContain(res.status());
    }
  });

  test("AC4 · los servicios ya no traen «requiere test de parche» y los turnos ya no traen el aviso", async ({ request }) => {
    const salon = await seedCategoryServiceProfessional(request, admin);
    const services = (await (await request.get(`${API_BASE}/api/services`, { headers: authHeaders(admin) })).json()) as unknown;
    const list = (Array.isArray(services) ? services : ((services as { content?: unknown[] }).content ?? [])) as Array<Record<string, unknown>>;
    expect(list.length).toBeGreaterThan(0);
    for (const svc of list) expect(svc).not.toHaveProperty("requiresPatchTest");

    const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const appt = await createAppointmentApi(request, admin, {
      clientId: client.id,
      professionalId: salon.professionalId,
      serviceId: salon.serviceId,
      startAt: `${day}T15:00:00Z`,
    });
    const one = (await (await request.get(`${API_BASE}/api/appointments/${appt.id}`, { headers: authHeaders(admin) })).json()) as Record<string, unknown>;
    expect(one).not.toHaveProperty("patchAlert");
    const range = await request.get(`${API_BASE}/api/appointments?from=${day}T00:00:00Z&to=${day}T23:59:59Z&professionalId=${salon.professionalId}`, { headers: authHeaders(admin) });
    expect(range.ok(), await range.text()).toBeTruthy();
    const rows = (await range.json()) as Array<Record<string, unknown>>;
    expect(rows.some((r) => r.id === appt.id)).toBe(true);
    for (const r of rows) expect(r).not.toHaveProperty("patchAlert");
  });

  test("AC5 · el recorrido guiado de la ficha técnica ya no tiene el paso de alergias", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto(`/app/clients/${client.id}/technical-sheet`);
    await expect(page.getByTestId("client-technical-sheet")).toBeVisible();
    await page.getByRole("button", { name: "Start guided tour" }).click();
    const tooltip = page.locator(".react-joyride__tooltip, [data-testid='tour-tooltip'], [role='alertdialog']").first();
    await expect(tooltip).toContainText("Technical sheet");
    await page.locator("[data-action='primary']").first().click();
    await expect(tooltip).toContainText("Sheet notes");
    await page.locator("[data-action='primary']").first().click();
    await expect(tooltip).toContainText("Technical history");
  });
});
