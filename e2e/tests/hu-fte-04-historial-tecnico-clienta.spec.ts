import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  authHeaders,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  type SeededSalon,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { createProfessionalWithLogin } from "../fixtures/booking";
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";

// HU-FTE-04 · Historial técnico en la ficha de la clienta (B3)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// 1 historial dentro de la pestaña «Ficha técnica» (notas y «Fórmula general» arriba) · 2 cada entrada: fecha,
// profesional, servicio y fórmula/campos · 3 filtros por plantilla y profesional · 4 paginación ·
// 5 anuladas excluidas · 6 clienta inactiva: se ve, no se edita · 7 sin dinero ni datos personales · 8 aislamiento

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAG = "TECHNICAL_RECORD";
const TEMPLATES = `${API_BASE}/api/settings/technical-templates`;

test.describe("HU-FTE-04 · historial técnico de la clienta", () => {
  let admin: string;
  let salon: SeededSalon;
  let second: { id: number };
  let secondName: string;
  let suffix: number;
  let client: { id: number; fullName: string };

  const history = (clientId: number, qs = "") => `${API_BASE}/api/clients/${clientId}/technical-entries${qs}`;

  async function visit(request: APIRequestContext, clientId: number, professionalId: number, technique: string) {
    const rec = await apiPostJson<{ id: number }>(request, admin, "/api/service-records", {
      clientId,
      lines: [{ serviceId: salon.serviceId, professionalId, quantity: 1, unitPrice: 50000 }],
    });
    const res = await request.put(`${API_BASE}/api/service-records/${rec.id}/technical-entries`, {
      headers: authHeaders(admin),
      data: {
        serviceId: salon.serviceId,
        professionalId,
        values: {
          technique,
          result: `Resultado ${technique}`,
          blocks: [{ zone: "ROOT", components: [{ name: `Tinte ${technique}`, quantity: 30, unit: "g" }] }],
        },
      },
    });
    expect(res.status(), await res.text()).toBe(200);
    return rec.id;
  }

  test.beforeAll(async ({ request }) => {
    suffix = Date.now();
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    admin = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, admin);
    secondName = `Segunda ${suffix}`;
    second = await createProfessionalWithLogin(request, admin, secondName, `fte04-${suffix}@test.com`);
    const set = await request.put(TEMPLATES, {
      headers: authHeaders(admin),
      data: { assignments: [{ categoryId: salon.categoryId, template: "COLOR" }] },
    });
    expect(set.status(), await set.text()).toBe(200);
    client = await seedClient(request, admin, `E2E FTE04 ${suffix}`);
    for (let i = 1; i <= 5; i++) await visit(request, client.id, salon.professionalId, `V${i}`);
    await visit(request, client.id, second.id, "V6");
  });

  test.afterAll(async ({ request }) => {
    await request.put(TEMPLATES, {
      headers: authHeaders(admin),
      data: { assignments: [{ categoryId: salon.categoryId, template: null }] },
    });
    await setGlobalFlag(request, FLAG, false);
  });

  test("AC2–5/7: la API pagina, filtra por plantilla y profesional, y no trae dinero", async ({ request }) => {
    const p0 = await (await request.get(history(client.id, "?page=0&size=5"), { headers: authHeaders(admin) })).json();
    expect(p0.totalElements).toBe(6);
    expect(p0.totalPages).toBe(2);
    expect(p0.content).toHaveLength(5);
    expect(p0.content[0].values.technique).toBe("V6"); // newest first
    expect(JSON.stringify(p0)).not.toMatch(/price|amount|unitPrice|phone|email/i);

    const p1 = await (await request.get(history(client.id, "?page=1&size=5"), { headers: authHeaders(admin) })).json();
    expect(p1.content).toHaveLength(1);

    const only = await (
      await request.get(history(client.id, `?professionalId=${second.id}&page=0&size=5`), { headers: authHeaders(admin) })
    ).json();
    expect(only.totalElements).toBe(1);
    expect(only.content[0].professionalName).toContain(secondName.toUpperCase().slice(0, 3));

    const libre = await (
      await request.get(history(client.id, "?template=LIBRE&page=0&size=5"), { headers: authHeaders(admin) })
    ).json();
    expect(libre.totalElements).toBe(0);

    // Sin `page` sigue siendo la lista simple de HU-FTE-03.
    const list = await (await request.get(history(client.id, "?limit=3"), { headers: authHeaders(admin) })).json();
    expect(Array.isArray(list)).toBe(true);
    expect(list).toHaveLength(3);
  });

  test("AC1–4: la pestaña «Ficha técnica» muestra el historial con filtros y paginación", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto(`/app/clients/${client.id}?tab=sheet`);
    const section = page.getByTestId("client-technical-history");
    await expect(page.getByTestId("client-technical-sheet")).toBeVisible(); // notas y fórmula general arriba
    await expect(section.getByTestId("technical-history-entry")).toHaveCount(5);
    const first = section.getByTestId("technical-history-entry").first();
    await expect(first).toContainText("V6");
    await expect(first).toContainText("Tinte V6");
    await expect(first).toContainText(secondName.toUpperCase().slice(0, 3));

    await section.getByRole("button", { name: /Next|Siguiente/ }).click();
    await expect(section.getByTestId("technical-history-entry")).toHaveCount(1);
    await expect(section.getByTestId("technical-history-entry")).toContainText("V1");

    await section.getByLabel(/Professional|Profesional/).selectOption(String(second.id));
    await expect(section.getByTestId("technical-history-entry")).toHaveCount(1);
    await expect(section.getByTestId("technical-history-entry")).toContainText("V6");

    await section.getByLabel(/Template|Plantilla/).selectOption("LIBRE");
    await expect(section.getByTestId("technical-history-empty")).toBeVisible();
  });

  test("AC6: una clienta inactiva muestra el historial pero no se edita", async ({ page, request }) => {
    const deact = await request.post(`${API_BASE}/api/clients/${client.id}/deactivate`, { headers: authHeaders(admin) });
    expect(deact.ok(), await deact.text()).toBeTruthy();
    await loginAsDemo(page);
    await page.goto(`/app/clients/${client.id}?tab=sheet`);
    await expect(page.getByTestId("technical-history-entry")).toHaveCount(5);
    await expect(page.getByLabel(/^(Notes|Notas)$/)).toBeDisabled();
  });

  test("AC8: clienta inexistente → 404 CLIENT_NOT_FOUND", async ({ request }) => {
    const res = await request.get(history(99999999, "?page=0&size=5"), { headers: authHeaders(admin) });
    expect(res.status()).toBe(404);
    expect(await res.text()).toContain("CLIENT_NOT_FOUND");
  });

  test("con el módulo apagado no hay historial en la pestaña", async ({ page, request }) => {
    await setTenantFlag(request, TENANT_ID, FLAG, false);
    try {
      await loginAsDemo(page);
      await page.goto(`/app/clients/${client.id}?tab=sheet`);
      await expect(page.getByTestId("client-technical-sheet")).toBeVisible();
      await expect(page.getByTestId("client-technical-history")).toHaveCount(0);
    } finally {
      await setTenantFlag(request, TENANT_ID, FLAG, true);
    }
  });
});
