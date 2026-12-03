import { expect, test } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  authHeaders,
  calendarVisibleWeekSlotIso,
  createAppointmentApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  type SeededSalon,
} from "../fixtures/api";
import { createProfessionalWithLogin } from "../fixtures/booking";
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";

// HU-FTE-06 · Alergias y test de parche — API (B4a)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// 1 alergias (lista rápida + texto ≤ 500 + fecha) · 2 tests de parche solo se agregan, «cargado por error» ·
// 3 vigencia configurable · 4 servicios que lo exigen · 5 estados de la alerta · 6 bloqueo opcional
// (409 PATCH_TEST_POSITIVE_BLOCKED) · 7 indicador de tipo en el calendario, en lote · 8 clienta ocasional sin
// alertas · 9 privacidad: sin dinero, profesional ve y registra, ajustes solo la administradora, módulo apagado
// → 403 · 10 sin test registrado. La pantalla (B4b) se prueba en hu-fte-06-alergias-test-parche-ui.spec.ts.

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAG = "TECHNICAL_RECORD";
const SETTINGS = `${API_BASE}/api/settings/patch-tests`;

const today = () => new Date().toISOString().slice(0, 10);
const WEEK = () => `${API_BASE}/api/appointments?from=${encodeURIComponent(new Date(Date.now() - 2 * 86_400_000).toISOString())}&to=${encodeURIComponent(new Date(Date.now() + 21 * 86_400_000).toISOString())}`;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test.describe("HU-FTE-06 · alergias y test de parche (API)", () => {
  let admin: string;
  let pro: { id: number; token: string };
  let salon: SeededSalon;
  let suffix: number;

  const base = (clientId: number) => `${API_BASE}/api/clients/${clientId}`;

  async function addTest(request: import("@playwright/test").APIRequestContext, token: string, clientId: number, result: string, on = today()) {
    const res = await request.post(`${base(clientId)}/patch-tests`, {
      headers: authHeaders(token),
      data: { performedOn: on, product: "Tinte rubio 7.1", result, notes: "Detrás de la oreja" },
    });
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as { id: number };
  }

  async function configure(request: import("@playwright/test").APIRequestContext, data: Record<string, unknown>) {
    const res = await request.put(SETTINGS, { headers: authHeaders(admin), data });
    expect(res.status(), await res.text()).toBe(200);
    return res.json();
  }

  test.beforeAll(async ({ request }) => {
    suffix = Date.now();
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    admin = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, admin);
    pro = await createProfessionalWithLogin(request, admin, `Pro Alertas ${suffix}`, `fte06-${suffix}@test.com`);
    await configure(request, { validityMonths: 6, blockOnPositive: false, requiredServiceIds: [] });
  });

  test.afterAll(async ({ request }) => {
    await configure(request, { validityMonths: 6, blockOnPositive: false, requiredServiceIds: [] });
    await setGlobalFlag(request, FLAG, false);
  });

  test("AC1 y AC10: alergias con lista rápida, texto y fecha; una clienta sin datos no tiene alerta", async ({ request }) => {
    const client = await seedClient(request, admin, `E2E FTE06 alergia ${suffix}`);
    const empty = await (await request.get(`${base(client.id)}/allergies`, { headers: authHeaders(admin) })).json();
    expect(empty.registered).toBe(false);
    expect((await (await request.get(`${base(client.id)}/alerts`, { headers: authHeaders(admin) })).json()).allergy).toBe(false);

    const put = await request.put(`${base(client.id)}/allergies`, {
      headers: authHeaders(admin),
      data: { allergens: ["PPD", "LATEX", "PPD"], notes: "Reacciona al amoníaco" },
    });
    expect(put.status(), await put.text()).toBe(200);
    const saved = await put.json();
    expect(saved.allergens).toEqual(["PPD", "LATEX"]);
    expect(saved.surveyedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await (await request.get(`${base(client.id)}/alerts`, { headers: authHeaders(admin) })).json()).allergy).toBe(true);

    for (const [data, code] of [
      [{ allergens: ["XX"] }, "ALLERGY_INVALID"],
      [{ allergens: [], notes: "x".repeat(501) }, "ALLERGY_NOTES_TOO_LONG"],
    ] as const) {
      const bad = await request.put(`${base(client.id)}/allergies`, { headers: authHeaders(admin), data });
      expect(bad.status()).toBe(400);
      expect(await bad.text()).toContain(code);
    }
  });

  test("AC2, AC3 y AC5: los tests solo se agregan, «cargado por error» no borra, y el estado sigue al último test", async ({ request }) => {
    const client = await seedClient(request, admin, `E2E FTE06 parche ${suffix}`);
    const status = async () => (await (await request.get(`${base(client.id)}/alerts`, { headers: authHeaders(admin) })).json()).patchStatus;
    expect(await status()).toBe("NONE");

    await addTest(request, admin, client.id, "NEGATIVE", daysAgo(60));
    expect(await status()).toBe("VALID");

    await configure(request, { validityMonths: 1 });
    expect(await status()).toBe("EXPIRED");
    await configure(request, { validityMonths: 6 });

    const positive = await addTest(request, admin, client.id, "POSITIVE", daysAgo(1));
    expect(await status()).toBe("POSITIVE");

    const noReason = await request.post(`${base(client.id)}/patch-tests/${positive.id}/void`, { headers: authHeaders(admin), data: { reason: " " } });
    expect(noReason.status()).toBe(400);
    const voided = await request.post(`${base(client.id)}/patch-tests/${positive.id}/void`, {
      headers: authHeaders(admin),
      data: { reason: "Cargado a la clienta equivocada" },
    });
    expect(voided.status(), await voided.text()).toBe(200);
    expect((await voided.json()).voided).toBe(true);
    expect(await status()).toBe("VALID"); // the mistaken positive stops counting…
    const list = (await (await request.get(`${base(client.id)}/patch-tests`, { headers: authHeaders(admin) })).json()) as Array<{ id: number; voided: boolean; createdByName: string }>;
    expect(list).toHaveLength(2); // …but it is not deleted
    expect(list.find((t) => t.id === positive.id)?.voided).toBe(true);
    expect(list[0].createdByName).toBeTruthy();

    const again = await request.post(`${base(client.id)}/patch-tests/${positive.id}/void`, { headers: authHeaders(admin), data: { reason: "otra vez" } });
    expect(again.status()).toBe(409);
    expect(await again.text()).toContain("PATCH_TEST_ALREADY_VOIDED");

    for (const [data, code] of [
      [{ performedOn: daysAgo(-3), product: "P", result: "NEGATIVE" }, "PATCH_TEST_DATE_IN_FUTURE"],
      [{ performedOn: today(), product: " ", result: "NEGATIVE" }, "PATCH_TEST_PRODUCT_REQUIRED"],
      [{ performedOn: today(), product: "P", result: "MAYBE" }, "PATCH_TEST_RESULT_INVALID"],
    ] as const) {
      const bad = await request.post(`${base(client.id)}/patch-tests`, { headers: authHeaders(admin), data });
      expect(bad.status()).toBe(400);
      expect(await bad.text()).toContain(code);
    }
  });

  test("AC4 y AC6: servicios que exigen test y bloqueo opcional con test positivo (409), que un negativo posterior levanta", async ({ request }) => {
    const client = await seedClient(request, admin, `E2E FTE06 bloqueo ${suffix}`);
    const view = await configure(request, { blockOnPositive: false, requiredServiceIds: [salon.serviceId] });
    expect(view.services.find((s: { id: number }) => s.id === salon.serviceId).requiresPatchTest).toBe(true);
    await addTest(request, admin, client.id, "POSITIVE", daysAgo(1));

    const line = { serviceId: salon.serviceId, professionalId: salon.professionalId, quantity: 1, unitPrice: 50000 };
    // Block off: it only warns.
    const open = await request.post(`${API_BASE}/api/service-records`, { headers: authHeaders(admin), data: { clientId: client.id, lines: [line] } });
    expect(open.status(), await open.text()).toBe(201);

    await configure(request, { blockOnPositive: true });
    const blocked = await request.post(`${API_BASE}/api/service-records`, { headers: authHeaders(admin), data: { clientId: client.id, lines: [line] } });
    expect(blocked.status()).toBe(409);
    expect(await blocked.text()).toContain("PATCH_TEST_POSITIVE_BLOCKED");

    // Editing a ficha that already had the service is not blocked again.
    const { id } = await open.json();
    const keep = await request.put(`${API_BASE}/api/service-records/${id}`, { headers: authHeaders(admin), data: { clientId: client.id, lines: [line] } });
    expect(keep.status(), await keep.text()).toBe(200);

    await addTest(request, admin, client.id, "NEGATIVE", today());
    const lifted = await request.post(`${API_BASE}/api/service-records`, { headers: authHeaders(admin), data: { clientId: client.id, lines: [line] } });
    expect(lifted.status(), await lifted.text()).toBe(201);
    await configure(request, { blockOnPositive: false, requiredServiceIds: [] });
  });

  test("AC7: el calendario trae el TIPO de alerta de cada turno, sin detalle", async ({ request }) => {
    const allergic = await seedClient(request, admin, `E2E FTE06 cal alérgica ${suffix}`);
    const positive = await seedClient(request, admin, `E2E FTE06 cal positiva ${suffix}`);
    await request.put(`${base(allergic.id)}/allergies`, { headers: authHeaders(admin), data: { allergens: ["PPD"] } });
    await addTest(request, admin, positive.id, "POSITIVE", today());
    await configure(request, { requiredServiceIds: [salon.serviceId] });

    const a1 = await createAppointmentApi(request, admin, { clientId: allergic.id, professionalId: salon.professionalId, serviceId: salon.serviceId, startAt: calendarVisibleWeekSlotIso(15, 0) });
    const a2 = await createAppointmentApi(request, admin, { clientId: positive.id, professionalId: salon.professionalId, serviceId: salon.serviceId, startAt: calendarVisibleWeekSlotIso(16, 0) });
    const list = (await (await request.get(WEEK(), { headers: authHeaders(admin) })).json()) as Array<{ id: number; patchAlert?: string | null }>;
    // The service requires a test and the allergic client has none → NO_VALID_TEST outranks ALLERGY.
    expect(list.find((a) => a.id === a1.id)?.patchAlert).toBe("NO_VALID_TEST");
    expect(list.find((a) => a.id === a2.id)?.patchAlert).toBe("POSITIVE");

    // A service that does NOT require the test only shows the allergy.
    await configure(request, { requiredServiceIds: [] });
    const again = (await (await request.get(WEEK(), { headers: authHeaders(admin) })).json()) as Array<{ id: number; patchAlert?: string | null }>;
    expect(again.find((a) => a.id === a1.id)?.patchAlert).toBe("ALLERGY");
    expect(again.find((a) => a.id === a2.id)?.patchAlert ?? null).toBeNull();
  });

  test("AC8: la clienta ocasional no tiene alertas ni se le cargan", async ({ request }) => {
    // The generic client is created on first use: a ficha without client belongs to it.
    const rec = await apiPostJson<{ clientId: number; clientGeneric: boolean }>(request, admin, "/api/service-records", {
      clientId: null,
      lines: [{ serviceId: salon.serviceId, professionalId: salon.professionalId, quantity: 1, unitPrice: 50000 }],
    });
    expect(rec.clientGeneric).toBe(true);
    const id = rec.clientId;
    const alerts = await (await request.get(`${base(id)}/alerts`, { headers: authHeaders(admin) })).json();
    expect(alerts.allergy).toBe(false);
    expect(alerts.patchStatus).toBe("NONE");
    const put = await request.put(`${base(id)}/allergies`, { headers: authHeaders(admin), data: { allergens: ["PPD"] } });
    expect(put.status()).toBe(409);
    expect(await put.text()).toContain("CLIENT_GENERIC_NO_ALERTS");
    const test = await request.post(`${base(id)}/patch-tests`, { headers: authHeaders(admin), data: { performedOn: today(), product: "P", result: "NEGATIVE" } });
    expect(test.status()).toBe(409);
  });

  test("AC9: la profesional ve y registra, pero los ajustes son de la administradora; sin dinero ni datos personales", async ({ request }) => {
    const client = await seedClient(request, admin, `E2E FTE06 prof ${suffix}`);
    const reg = await addTest(request, pro.token, client.id, "NEGATIVE");
    expect(reg.id).toBeGreaterThan(0);
    const put = await request.put(`${base(client.id)}/allergies`, { headers: authHeaders(pro.token), data: { allergens: ["FRAGRANCE"] } });
    expect(put.status(), await put.text()).toBe(200);
    const list = await request.get(`${base(client.id)}/patch-tests`, { headers: authHeaders(pro.token) });
    expect(list.status()).toBe(200);
    expect(JSON.stringify(await list.json())).not.toMatch(/price|amount|phone|email/i);

    expect((await request.get(SETTINGS, { headers: authHeaders(pro.token) })).status()).toBe(403);
    expect((await request.put(SETTINGS, { headers: authHeaders(pro.token), data: { validityMonths: 3 } })).status()).toBe(403);
  });

  test("AC9 y aislamiento: ajustes fuera de rango, clienta inexistente y módulo apagado", async ({ request }) => {
    for (const data of [{ validityMonths: 0 }, { validityMonths: 61 }]) {
      const bad = await request.put(SETTINGS, { headers: authHeaders(admin), data });
      expect(bad.status()).toBe(400);
      expect(await bad.text()).toContain("PATCH_VALIDITY_INVALID");
    }
    const unknown = await request.get(`${base(99999999)}/alerts`, { headers: authHeaders(admin) });
    expect(unknown.status()).toBe(404);
    expect(await unknown.text()).toContain("CLIENT_NOT_FOUND");

    await setTenantFlag(request, TENANT_ID, FLAG, false);
    try {
      const off = await request.get(`${base(1)}/allergies`, { headers: authHeaders(admin) });
      expect(off.status()).toBe(403);
      expect(await off.text()).toContain("TECHNICAL_RECORD_DISABLED");
    } finally {
      await setTenantFlag(request, TENANT_ID, FLAG, true);
    }
  });
});
