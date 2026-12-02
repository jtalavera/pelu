import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  authHeaders,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  type SeededSalon,
} from "../fixtures/api";
import { DEMO_PASSWORD } from "../fixtures/auth";
import { createProfessionalWithLogin } from "../fixtures/booking";
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";

// HU-FTE-01 · Registro técnico de la visita (B1a: API; las pantallas llegan con B1b)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio (todo con el flag TECHNICAL_RECORD encendido para el salón; apagado: 403 TECHNICAL_RECORD_DISABLED):
//  1 plantilla por categoría ... Configuración → Catálogo: GET/PUT /api/settings/technical-templates (solo la administradora); Color y Libre
//  2 sugerencia ............... «Coloración» propone Color; sin coincidencia, nada
//  3 dónde se carga ........... la ficha lista un lugar por (servicio, profesional) cuya categoría tiene plantilla
//  4 clave y líneas ........... un registro por (ficha, servicio, profesional); recrear las líneas no lo borra; sin servicio: «sin servicio asociado»
//  5 quién edita .............. la profesional solo los propios, en una ficha abierta de hoy; también con sesión por PIN
//  6 ficha cobrada ............ solo lectura para la profesional; la administradora corrige con motivo obligatorio (queda en la auditoría)
//  7 ficha anulada ............ los registros se conservan en solo lectura
//  8 aviso antes de cobrar .... el interruptor del salón (apagado por defecto)
//  9 validación en el servidor . 400 TECHNICAL_ENTRY_INVALID con el campo
// 10 sin montos ............... el registro y su respuesta no traen costos
// 11 aislamiento .............. 404 entre salones (mt-isolation/mt-ficha-tecnica.spec.ts)

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAG = "TECHNICAL_RECORD";
const TEMPLATES = `${API_BASE}/api/settings/technical-templates`;
const entriesOf = (recordId: number) => `${API_BASE}/api/service-records/${recordId}/technical-entries`;

type Slot = { serviceId: number; professionalId: number; template: string; entryId: number | null; editable: boolean };
type Entry = { id: number; serviceId: number; professionalId: number; template: string; values: Record<string, unknown>; editable: boolean };
type RecordView = {
  serviceRecordStatus: string;
  correctionRequired: boolean;
  warnBeforeCharge: boolean;
  slots: Slot[];
  entries: Entry[];
  orphans: Entry[];
};

test.describe("HU-FTE-01 · Registro técnico de la visita", () => {
  let admin: string;
  let salon: SeededSalon;
  let clientId: number;

  const get = (request: APIRequestContext, token: string, url: string) => request.get(url, { headers: authHeaders(token) });
  const put = (request: APIRequestContext, token: string, url: string, data: unknown) =>
    request.put(url, { headers: authHeaders(token), data });

  async function ficha(request: APIRequestContext, lines: Array<{ serviceId: number; professionalId: number }>) {
    const rec = await apiPostJson<{ id: number }>(request, admin, "/api/service-records", {
      clientId,
      lines: lines.map((l) => ({ ...l, quantity: 1, unitPrice: 50000 })),
    });
    return rec.id;
  }

  async function view(request: APIRequestContext, token: string, recordId: number): Promise<RecordView> {
    const res = await get(request, token, entriesOf(recordId));
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as RecordView;
  }

  const save = (request: APIRequestContext, token: string, recordId: number, serviceId: number, professionalId: number, values: unknown, extra: object = {}) =>
    put(request, token, entriesOf(recordId), { serviceId, professionalId, values, ...extra });

  test.beforeAll(async ({ request }) => {
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    admin = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, admin);
    clientId = (await seedClient(request, admin, `E2E FTE01 ${Date.now()}`)).id;
    // Color for the seeded category.
    const res = await put(request, admin, TEMPLATES, { assignments: [{ categoryId: salon.categoryId, template: "COLOR" }] });
    expect(res.status(), await res.text()).toBe(200);
  });

  test.afterAll(async ({ request }) => {
    await put(request, admin, TEMPLATES, { assignments: [{ categoryId: salon.categoryId, template: null }], warnBeforeCharge: false });
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    await setGlobalFlag(request, FLAG, false);
  });

  // ── 1, 2 y 8 · plantillas de las categorías ────────────────────────────────────────────────

  test("AC1/2/8: la configuración lista las categorías de servicios con su plantilla, propone una por el nombre y guarda el aviso", async ({ request }) => {
    const proposed = await apiPostJson<{ id: number }>(request, admin, "/api/service-categories", { name: `Coloración E2E ${Date.now()}`, accentKey: "stone" });
    const plain = await apiPostJson<{ id: number }>(request, admin, "/api/service-categories", { name: `Corte E2E ${Date.now()}`, accentKey: "stone" });

    const res = await get(request, admin, TEMPLATES);
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as {
      categories: Array<{ id: number; template: string | null; suggestion: string | null }>;
      availableTemplates: string[];
      warnBeforeCharge: boolean;
    };
    expect(body.availableTemplates).toEqual(["COLOR", "LIBRE"]);
    expect(body.warnBeforeCharge).toBe(false); // off by default
    expect(body.categories.find((c) => c.id === salon.categoryId)).toMatchObject({ template: "COLOR", suggestion: null });
    expect(body.categories.find((c) => c.id === proposed.id)).toMatchObject({ template: null, suggestion: "COLOR" });
    expect(body.categories.find((c) => c.id === plain.id)).toMatchObject({ template: null, suggestion: null });

    const set = await put(request, admin, TEMPLATES, { assignments: [{ categoryId: proposed.id, template: "libre" }], warnBeforeCharge: true });
    expect(set.status()).toBe(200);
    const after = (await set.json()) as typeof body;
    expect(after.categories.find((c) => c.id === proposed.id)!.template).toBe("LIBRE");
    expect(after.warnBeforeCharge).toBe(true);
    await put(request, admin, TEMPLATES, { assignments: [{ categoryId: proposed.id, template: null }], warnBeforeCharge: false });
  });

  test("AC1: una plantilla que todavía no existe o de otro tipo se rechaza", async ({ request }) => {
    for (const [template, error] of [
      ["BARBERIA", "TECHNICAL_TEMPLATE_NOT_AVAILABLE"],
      ["NOPE", "TECHNICAL_TEMPLATE_INVALID"],
    ] as const) {
      const res = await put(request, admin, TEMPLATES, { assignments: [{ categoryId: salon.categoryId, template }] });
      expect(res.status()).toBe(400);
      expect(await res.json()).toEqual({ error });
    }
    const missing = await put(request, admin, TEMPLATES, { assignments: [{ categoryId: 99999999, template: "LIBRE" }] });
    expect(missing.status()).toBe(404);
    expect(await missing.json()).toEqual({ error: "CATEGORY_NOT_FOUND" });
  });

  // ── 3, 4, 9 y 10 · el registro ─────────────────────────────────────────────────────────────

  test("AC3/4/9/10: la ficha ofrece un lugar por servicio y profesional; se guarda uno por clave, validado y sin montos", async ({ request }) => {
    const recordId = await ficha(request, [{ serviceId: salon.serviceId, professionalId: salon.professionalId }]);

    const before = await view(request, admin, recordId);
    expect(before.slots).toHaveLength(1);
    expect(before.slots[0]).toMatchObject({ serviceId: salon.serviceId, professionalId: salon.professionalId, template: "COLOR", entryId: null });
    expect(before.serviceRecordStatus).toBe("OPEN");
    expect(before.correctionRequired).toBe(false);

    // Invalid by schema: the field comes back, nothing is kept.
    for (const [values, field] of [
      [{ rating: 9 }, "rating"],
      [{ technique: "x".repeat(121) }, "technique"],
      [{ price: 100000 }, "price"],
      [{ notes: "es de Libre" }, "notes"],
    ] as const) {
      const bad = await save(request, admin, recordId, salon.serviceId, salon.professionalId, values);
      expect(bad.status()).toBe(400);
      expect(await bad.json()).toEqual({ error: "TECHNICAL_ENTRY_INVALID", field });
    }
    expect((await view(request, admin, recordId)).entries).toHaveLength(0);

    const ok = await save(request, admin, recordId, salon.serviceId, salon.professionalId, { technique: "  Balayage  ", result: "Rubio", rating: 4, generalNotes: "   " });
    expect(ok.status(), await ok.text()).toBe(200);
    const first = (await ok.json()) as RecordView;
    expect(first.entries).toHaveLength(1);
    expect(first.entries[0].values).toEqual({ technique: "Balayage", result: "Rubio", rating: 4 }); // trimmed, blank left out
    expect(first.slots[0].entryId).toBe(first.entries[0].id);

    // Saving again updates the same record (one per ficha + service + professional).
    const again = (await (await save(request, admin, recordId, salon.serviceId, salon.professionalId, { technique: "Balayage + tóner", rating: 5 })).json()) as RecordView;
    expect(again.entries).toHaveLength(1);
    expect(again.entries[0].id).toBe(first.entries[0].id);
    expect(again.entries[0].values).toEqual({ technique: "Balayage + tóner", rating: 5 });

    // No amounts anywhere (RT-10).
    expect(JSON.stringify(again).toLowerCase()).not.toMatch(/price|amount|cost|precio|monto|gs\./);
  });

  test("AC3: un servicio que no está en la ficha, o sin plantilla, no admite registro", async ({ request }) => {
    const other = await seedCategoryServiceProfessional(request, admin); // its category has no template
    const recordId = await ficha(request, [
      { serviceId: salon.serviceId, professionalId: salon.professionalId },
      { serviceId: other.serviceId, professionalId: other.professionalId },
    ]);
    const slots = (await view(request, admin, recordId)).slots;
    expect(slots.map((s) => s.serviceId)).toEqual([salon.serviceId]); // only the one whose category asks for it

    const noTemplate = await save(request, admin, recordId, other.serviceId, other.professionalId, {});
    expect(noTemplate.status()).toBe(400);
    expect(await noTemplate.json()).toEqual({ error: "TECHNICAL_TEMPLATE_NOT_ASSIGNED" });
    const notInRecord = await save(request, admin, recordId, salon.serviceId, other.professionalId, {});
    expect(notInRecord.status()).toBe(400);
    expect(await notInRecord.json()).toEqual({ error: "TECHNICAL_ENTRY_SERVICE_NOT_IN_RECORD" });
  });

  test("AC4: recrear las líneas de la ficha no borra el registro; sin servicio se muestra aparte y se puede eliminar", async ({ request }) => {
    const recordId = await ficha(request, [{ serviceId: salon.serviceId, professionalId: salon.professionalId }]);
    const saved = (await (await save(request, admin, recordId, salon.serviceId, salon.professionalId, { technique: "Raíz" })).json()) as RecordView;
    const entryId = saved.entries[0].id;

    // The administrator edits the ficha: the service is replaced by another one.
    const other = await seedCategoryServiceProfessional(request, admin);
    const edit = await put(request, admin, `${API_BASE}/api/service-records/${recordId}`, {
      clientId,
      lines: [{ serviceId: other.serviceId, professionalId: other.professionalId, quantity: 1, unitPrice: 50000 }],
    });
    expect(edit.status(), await edit.text()).toBe(200);

    const after = await view(request, admin, recordId);
    expect(after.slots).toHaveLength(0);
    expect(after.entries).toHaveLength(0);
    expect(after.orphans.map((o) => o.id)).toEqual([entryId]); // «Registros sin servicio asociado»

    // Putting the service back brings the record back.
    const back = await put(request, admin, `${API_BASE}/api/service-records/${recordId}`, {
      clientId,
      lines: [{ serviceId: salon.serviceId, professionalId: salon.professionalId, quantity: 1, unitPrice: 50000 }],
    });
    expect(back.status()).toBe(200);
    const restored = await view(request, admin, recordId);
    expect(restored.orphans).toHaveLength(0);
    expect(restored.entries.map((e) => e.id)).toEqual([entryId]);

    // An orphan can be deleted.
    await put(request, admin, `${API_BASE}/api/service-records/${recordId}`, { clientId, lines: [{ serviceId: other.serviceId, professionalId: other.professionalId, quantity: 1, unitPrice: 50000 }] });
    const del = await request.delete(`${entriesOf(recordId)}/${entryId}`, { headers: authHeaders(admin) });
    expect(del.status(), await del.text()).toBe(200);
    expect(((await del.json()) as RecordView).orphans).toHaveLength(0);
  });

  // ── 5 · la profesional ─────────────────────────────────────────────────────────────────────

  test("AC5: la profesional edita solo sus registros en una ficha abierta de hoy", async ({ request }) => {
    const ana = await createProfessionalWithLogin(request, admin, "Prof FTE Ana", `ana-fte-${Date.now()}@example.com`);
    const bea = await createProfessionalWithLogin(request, admin, "Prof FTE Bea", `bea-fte-${Date.now()}@example.com`);
    const recordId = await ficha(request, [
      { serviceId: salon.serviceId, professionalId: ana.id },
      { serviceId: salon.serviceId, professionalId: bea.id },
    ]);

    const mine = await save(request, ana.token, recordId, salon.serviceId, ana.id, { technique: "Mía" });
    expect(mine.status(), await mine.text()).toBe(200);
    const theirs = await save(request, ana.token, recordId, salon.serviceId, bea.id, { technique: "De Bea" });
    expect(theirs.status()).toBe(403);
    expect(await theirs.json()).toEqual({ error: "TECHNICAL_ENTRY_NOT_OWN" });

    const seen = await view(request, ana.token, recordId);
    expect(seen.slots.map((s) => `${s.professionalId === ana.id ? "ana" : "bea"}:${s.editable}`).sort()).toEqual(["ana:true", "bea:false"]);
    expect(seen.correctionRequired).toBe(false); // only the administrator corrects

    // She cannot reach the salon's templates.
    expect((await get(request, ana.token, TEMPLATES)).status()).toBe(403);
    expect((await put(request, ana.token, TEMPLATES, { assignments: [] })).status()).toBe(403);
  });

  test("AC5: una sesión por PIN de un dispositivo compartido también edita sus registros", async ({ request }) => {
    const pin = String(100000 + Math.floor(Math.random() * 899999));
    const pro = await apiPostJson<{ id: number }>(request, admin, "/api/professionals", { fullName: `E2E Pin FTE ${Date.now()}`, pin, email: null });
    const device = await apiPostJson<{ deviceToken: string }>(request, admin, "/api/shared-devices", { name: `E2E Disp FTE ${Date.now()}`, password: DEMO_PASSWORD });
    const login = await request.post(`${API_BASE}/api/shared-device/pin-login`, {
      headers: { "X-Femme-Device": device.deviceToken, "Content-Type": "application/json" },
      data: { professionalId: pro.id, pin },
    });
    expect(login.ok(), await login.text()).toBeTruthy();
    const session = ((await login.json()) as { accessToken: string }).accessToken;
    const headers = { ...authHeaders(session), "X-Femme-Device": device.deviceToken };

    const recordId = await ficha(request, [{ serviceId: salon.serviceId, professionalId: pro.id }]);
    const res = await request.put(entriesOf(recordId), { headers, data: { serviceId: salon.serviceId, professionalId: pro.id, values: { technique: "Desde el PIN" } } });
    expect(res.status(), await res.text()).toBe(200);
    expect(((await res.json()) as RecordView).entries[0].values).toEqual({ technique: "Desde el PIN" });
    expect((await request.get(TEMPLATES, { headers })).status()).toBe(403); // not the templates
  });

  // ── 6 y 7 · cobrada y anulada ──────────────────────────────────────────────────────────────

  test("AC6: una ficha cobrada es de solo lectura para la profesional y la administradora corrige con motivo", async ({ request }) => {
    await ensureActiveFiscalStampForInvoices(request, admin);
    await ensureCashSessionOpenApi(request, admin);
    await ensureValidSifenIssuerProfile(request, admin);
    const ana = await createProfessionalWithLogin(request, admin, "Prof FTE Cobro", `cobro-fte-${Date.now()}@example.com`);
    const recordId = await ficha(request, [{ serviceId: salon.serviceId, professionalId: ana.id }]);
    expect((await save(request, ana.token, recordId, salon.serviceId, ana.id, { technique: "Antes de cobrar" })).status()).toBe(200);

    await apiPostJson(request, admin, "/api/invoices", {
      clientId,
      clientDisplayName: null,
      clientRucOverride: null,
      discountType: null,
      discountValue: null,
      lines: [{ serviceId: salon.serviceId, description: "E2E FTE", quantity: 1, unitPrice: 50000, discountType: null, discountValue: null }],
      payments: [{ method: "CASH", amount: 50000 }],
      serviceRecordId: recordId,
      tipsAmount: 0,
    });

    const seen = await view(request, ana.token, recordId);
    expect(seen.serviceRecordStatus).toBe("CLOSED");
    expect(seen.entries).toHaveLength(1); // she still sees it
    expect(seen.slots[0].editable).toBe(false);
    const refused = await save(request, ana.token, recordId, salon.serviceId, ana.id, { technique: "Después" });
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toEqual({ error: "SERVICE_RECORD_NOT_OPEN" });

    // The administrator: a reason is mandatory.
    expect((await view(request, admin, recordId)).correctionRequired).toBe(true);
    const noReason = await save(request, admin, recordId, salon.serviceId, ana.id, { technique: "Corregida" });
    expect(noReason.status()).toBe(400);
    expect(await noReason.json()).toEqual({ error: "CORRECTION_REASON_REQUIRED" });
    const tooLong = await save(request, admin, recordId, salon.serviceId, ana.id, { technique: "x" }, { correctionReason: "x".repeat(501) });
    expect(tooLong.status()).toBe(400);
    expect(await tooLong.json()).toEqual({ error: "CORRECTION_REASON_TOO_LONG" });

    const reason = `Error de tipeo ${Date.now()}`;
    const fixed = await save(request, admin, recordId, salon.serviceId, ana.id, { technique: "Corregida" }, { correctionReason: reason });
    expect(fixed.status(), await fixed.text()).toBe(200);
    expect(((await fixed.json()) as RecordView).entries[0].values).toEqual({ technique: "Corregida" });

    // The reason stays in the audit trail (RT-08).
    const audit = await get(request, admin, `${API_BASE}/api/audit?size=50`);
    expect(audit.ok(), await audit.text()).toBeTruthy();
    const rows = JSON.stringify(await audit.json());
    expect(rows).toContain("technical-entries");
    expect(rows).toContain("correct-charged");
  });

  test("AC7: una ficha anulada conserva sus registros en solo lectura", async ({ request }) => {
    const recordId = await ficha(request, [{ serviceId: salon.serviceId, professionalId: salon.professionalId }]);
    const saved = (await (await save(request, admin, recordId, salon.serviceId, salon.professionalId, { technique: "Raíz" })).json()) as RecordView;
    await apiPostJson(request, admin, `/api/service-records/${recordId}/void`, { voidReason: "E2E FTE anulada" });

    const after = await view(request, admin, recordId);
    expect(after.serviceRecordStatus).toBe("VOIDED");
    expect(after.entries).toHaveLength(1); // kept
    expect(after.slots[0].editable).toBe(false);
    const edit = await save(request, admin, recordId, salon.serviceId, salon.professionalId, { technique: "Otra" });
    expect(edit.status()).toBe(409);
    expect(await edit.json()).toEqual({ error: "SERVICE_RECORD_VOIDED" });
    const del = await request.delete(`${entriesOf(recordId)}/${saved.entries[0].id}`, { headers: authHeaders(admin) });
    expect(del.status()).toBe(409);
  });

  // ── Libre y flag ───────────────────────────────────────────────────────────────────────────

  test("AC1/9: la plantilla Libre tiene notas libres y no acepta los campos de Color", async ({ request }) => {
    const libre = await seedCategoryServiceProfessional(request, admin);
    expect((await put(request, admin, TEMPLATES, { assignments: [{ categoryId: libre.categoryId, template: "LIBRE" }] })).status()).toBe(200);
    const recordId = await ficha(request, [{ serviceId: libre.serviceId, professionalId: libre.professionalId }]);

    const ok = await save(request, admin, recordId, libre.serviceId, libre.professionalId, { notes: "  Cambió el largo  " });
    expect(ok.status(), await ok.text()).toBe(200);
    expect(((await ok.json()) as RecordView).entries[0]).toMatchObject({ template: "LIBRE", values: { notes: "Cambió el largo" } });
    const bad = await save(request, admin, recordId, libre.serviceId, libre.professionalId, { technique: "no es de Libre" });
    expect(bad.status()).toBe(400);
    expect(await bad.json()).toEqual({ error: "TECHNICAL_ENTRY_INVALID", field: "technique" });
    const long = await save(request, admin, recordId, libre.serviceId, libre.professionalId, { notes: "x".repeat(2001) });
    expect(await long.json()).toEqual({ error: "TECHNICAL_ENTRY_INVALID", field: "notes" });
  });

  test("con el flag apagado todo responde 403 TECHNICAL_RECORD_DISABLED", async ({ request }) => {
    const recordId = await ficha(request, [{ serviceId: salon.serviceId, professionalId: salon.professionalId }]);
    await setTenantFlag(request, TENANT_ID, FLAG, false);
    try {
      for (const res of [
        await get(request, admin, entriesOf(recordId)),
        await save(request, admin, recordId, salon.serviceId, salon.professionalId, {}),
        await get(request, admin, TEMPLATES),
        await put(request, admin, TEMPLATES, { assignments: [] }),
      ]) {
        expect(res.status()).toBe(403);
        expect(await res.json()).toEqual({ error: "TECHNICAL_RECORD_DISABLED" });
      }
    } finally {
      await setTenantFlag(request, TENANT_ID, FLAG, true);
    }
  });
});
