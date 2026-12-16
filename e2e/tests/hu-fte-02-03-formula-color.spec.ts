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
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";

// HU-FTE-02 · Fórmula de color estructurada  y  HU-FTE-03 · Repetir o ajustar la fórmula anterior (B2a: API;
// la pantalla llega con B2b)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// HU-FTE-02
//  1 bloques ................ hasta 4, con zona (Raíz, Largos, Puntas, Matiz/Tóner u «Otra» con nombre)
//  2 componentes ............ hasta 6: producto del catálogo o texto libre, tono ≤ 40, cantidad (0, 1000], g o ml
//  3 producto del catálogo .. del salón y de tipo PRODUCT; se guarda su nombre en ese momento (instantánea)
//  4 oxidante ............... volumen 10/20/30/40/otro, cantidad, unidad y proporción editable (≤ 20)
//  5 tiempo de pose ......... minutos enteros 0–240
//  6 datos generales ........ técnica, resultado y valoración (ya en B1)
//  7 totales ................ los suma la pantalla (B2b)
//  9 convivencia con HU-68 .. la nota permanente de la clienta no se toca
// HU-FTE-03
//  2 copia editable ......... basedOnEntryId se guarda
//  3 elegir otra ............ GET /api/clients/{id}/technical-entries lista las visitas anteriores de la clienta
//  4 productos que ya no están: la lista marca los no disponibles
//  5 sin historial .......... lista vacía
//  6 misma clienta .......... una base de otra clienta o de otra plantilla es TECHNICAL_ENTRY_BASE_INVALID

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAG = "TECHNICAL_RECORD";
const TEMPLATES = `${API_BASE}/api/settings/technical-templates`;
const entriesOf = (recordId: number) => `${API_BASE}/api/service-records/${recordId}/technical-entries`;
const historyOf = (clientId: number, query = "") => `${API_BASE}/api/clients/${clientId}/technical-entries${query}`;

type Component = { productId?: number; name?: string; tone?: string; quantity: number; unit: string };
type Block = { zone: string; zoneName?: string; components?: Component[]; oxidizer?: Record<string, unknown>; poseMinutes?: number };
type Entry = { id: number; values: { blocks?: Array<{ components?: Component[] }>; technique?: string }; basedOnEntryId: number | null };
type RecordView = { entries: Entry[] };
type HistoryItem = { entryId: number; serviceRecordId: number; template: string; values: Entry["values"]; unavailableProductIds: number[] };

test.describe("HU-FTE-02/03 · Fórmula de color y repetir la anterior", () => {
  let admin: string;
  let salon: SeededSalon;
  let majirel: { id: number; name: string };

  const put = (request: APIRequestContext, recordId: number, values: unknown, extra: object = {}) =>
    request.put(entriesOf(recordId), { headers: authHeaders(admin), data: { serviceId: salon.serviceId, professionalId: salon.professionalId, values, ...extra } });

  async function ficha(request: APIRequestContext, clientId: number) {
    const rec = await apiPostJson<{ id: number }>(request, admin, "/api/service-records", {
      clientId,
      lines: [{ serviceId: salon.serviceId, professionalId: salon.professionalId, quantity: 1, unitPrice: 50000 }],
    });
    return rec.id;
  }

  const formula = (productId: number | null, extra: Partial<Block> = {}): { blocks: Block[] } => ({
    blocks: [
      {
        zone: "ROOT",
        components: [productId ? { productId, tone: "7.1", quantity: 30, unit: "g" } : { name: "Tóner casero", quantity: 10, unit: "ml" }],
        ...extra,
      },
    ],
  });

  async function invalid(request: APIRequestContext, recordId: number, values: unknown, field: string) {
    const res = await put(request, recordId, values);
    expect(res.status(), await res.text()).toBe(400);
    expect(await res.json()).toEqual({ error: "TECHNICAL_ENTRY_INVALID", field });
  }

  test.beforeAll(async ({ request }) => {
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    admin = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, admin);
    const res = await request.put(TEMPLATES, { headers: authHeaders(admin), data: { assignments: [{ categoryId: salon.categoryId, template: "COLOR" }] } });
    expect(res.status(), await res.text()).toBe(200);
    const suffix = Date.now();
    const cat = await apiPostJson<{ id: number }>(request, admin, "/api/service-categories", { name: `Tintes E2E ${suffix}`, accentKey: "stone", kind: "PRODUCT" });
    majirel = await apiPostJson<{ id: number; name: string }>(request, admin, "/api/services", {
      name: `Majirel 7.1 ${suffix}`,
      categoryId: cat.id,
      priceMinor: 90000,
      durationMinutes: 1,
      kind: "PRODUCT",
      sku: `MAJ-${suffix}`,
    });
  });

  test.afterAll(async ({ request }) => {
    await request.put(TEMPLATES, { headers: authHeaders(admin), data: { assignments: [{ categoryId: salon.categoryId, template: null }] } });
    await setGlobalFlag(request, FLAG, false);
  });

  test("HU-FTE-02 AC1/2/4/5: bloques por zona con componentes, oxidante y tiempo de pose se guardan normalizados", async ({ request }) => {
    const client = await seedClient(request, admin, `E2E FTE02 ${Date.now()}`);
    const recordId = await ficha(request, client.id);
    const values = {
      technique: "Balayage",
      rating: 4,
      blocks: [
        {
          zone: "ROOT",
          components: [
            { productId: majirel.id, tone: "7.1", quantity: 30, unit: "g" },
            { name: "  Tóner casero ", quantity: 12.345, unit: "g" },
          ],
          oxidizer: { volume: 20, quantity: 60, unit: "ml", ratio: "1 : 1,5" },
          poseMinutes: 35,
        },
        { zone: "OTHER", zoneName: "Contorno", components: [{ name: "Matiz", quantity: 5, unit: "g" }] },
      ],
    };
    const res = await put(request, recordId, values);
    expect(res.status(), await res.text()).toBe(200);
    const saved = ((await res.json()) as RecordView).entries[0];
    const blocks = saved.values.blocks as Array<Record<string, unknown> & { components: Array<Record<string, unknown>> }>;
    expect(blocks).toHaveLength(2);
    expect(blocks[0].components[0]).toMatchObject({ productId: majirel.id, name: majirel.name, quantity: 30, unit: "g" });
    expect(blocks[0].components[1]).toMatchObject({ name: "Tóner casero", quantity: 12.35 });
    expect(blocks[0].components[1].productId).toBeUndefined();
    expect(blocks[0].oxidizer).toMatchObject({ volume: "20", quantity: 60, unit: "ml", ratio: "1 : 1,5" });
    expect(blocks[0].poseMinutes).toBe(35);
    expect(blocks[1]).toMatchObject({ zone: "OTHER", zoneName: "Contorno" });
  });

  test("HU-FTE-02 AC1/2/4/5: los límites del esquema se rechazan con el campo", async ({ request }) => {
    const client = await seedClient(request, admin, `E2E FTE02 lim ${Date.now()}`);
    const recordId = await ficha(request, client.id);
    const four = ["ROOT", "LENGTHS", "ENDS", "TONER"].map((zone) => ({ zone }));
    expect((await put(request, recordId, { blocks: four })).status()).toBe(200);
    await invalid(request, recordId, { blocks: [...four, { zone: "ROOT" }] }, "blocks");
    await invalid(request, recordId, { blocks: [{ zone: "NOPE" }] }, "blocks[0].zone");
    await invalid(request, recordId, { blocks: [{ zone: "OTHER" }] }, "blocks[0].zoneName");
    const seven = Array.from({ length: 7 }, (_, i) => ({ name: `P${i}`, quantity: 1, unit: "g" }));
    await invalid(request, recordId, { blocks: [{ zone: "ROOT", components: seven }] }, "blocks[0].components");
    for (const quantity of [0, -1, 1000.01]) {
      await invalid(request, recordId, formula(null, { components: [{ name: "x", quantity, unit: "g" }] }), "blocks[0].components[0].quantity");
    }
    await invalid(request, recordId, formula(null, { components: [{ name: "x", quantity: 5, unit: "kg" }] }), "blocks[0].components[0].unit");
    await invalid(request, recordId, formula(null, { components: [{ name: "x", tone: "t".repeat(41), quantity: 5, unit: "g" }] }), "blocks[0].components[0].tone");
    await invalid(request, recordId, formula(null, { components: [{ quantity: 5, unit: "g" }] }), "blocks[0].components[0].name");
    await invalid(request, recordId, formula(null, { oxidizer: { volume: 15, quantity: 10, unit: "ml" } }), "blocks[0].oxidizer.volume");
    await invalid(request, recordId, formula(null, { oxidizer: { volume: "OTHER", quantity: 10, unit: "ml" } }), "blocks[0].oxidizer.volumeOther");
    await invalid(request, recordId, formula(null, { poseMinutes: 241 }), "blocks[0].poseMinutes");
    await invalid(request, recordId, formula(null, { poseMinutes: -1 }), "blocks[0].poseMinutes");
    expect((await put(request, recordId, formula(null, { poseMinutes: 240 }))).status()).toBe(200);
  });

  test("HU-FTE-02 AC10: ningún monto en la fórmula", async ({ request }) => {
    const client = await seedClient(request, admin, `E2E FTE02 rt10 ${Date.now()}`);
    const recordId = await ficha(request, client.id);
    await invalid(request, recordId, formula(null, { components: [{ name: "x", quantity: 5, unit: "g", price: 1000 } as Component] }), "blocks[0].components[0].price");
    await invalid(request, recordId, { blocks: [{ zone: "ROOT", cost: 5 }] }, "blocks[0].cost");
  });

  test("HU-FTE-02 AC3: el producto debe ser del salón y de tipo PRODUCT; se guarda su nombre de ese momento", async ({ request }) => {
    const client = await seedClient(request, admin, `E2E FTE02 prod ${Date.now()}`);
    const recordId = await ficha(request, client.id);
    // A SERVICE (not a product) and a product that does not exist.
    await invalid(request, recordId, formula(salon.serviceId), "blocks[0].components[0].productId");
    await invalid(request, recordId, formula(99999999), "blocks[0].components[0].productId");

    const ok = await put(request, recordId, formula(majirel.id));
    expect(ok.status(), await ok.text()).toBe(200);
    // Saving the record again keeps the name it was saved with (the rename/deactivation case is in the Spring tests).
    const again = (await (await put(request, recordId, formula(majirel.id))).json()) as RecordView;
    expect(again.entries[0].values.blocks![0].components![0].name).toBe(majirel.name);
  });

  test("HU-FTE-03 AC2/3/4/5: la historia de la clienta, la base guardada y los productos que ya no están", async ({ request }) => {
    const client = await seedClient(request, admin, `E2E FTE03 ${Date.now()}`);
    const first = await ficha(request, client.id);

    // AC5: sin historia no hay nada que ofrecer.
    expect(await (await request.get(historyOf(client.id, `?template=COLOR&excludeRecordId=${first}`), { headers: authHeaders(admin) })).json()).toEqual([]);

    // A past ficha with a formula (charged through the admin correction path is not needed: the record is saved while open).
    const past = await ficha(request, client.id);
    expect((await put(request, past, formula(majirel.id, { poseMinutes: 30 }) as never)).status()).toBe(200);
    const history = (await (await request.get(historyOf(client.id, `?template=COLOR&excludeRecordId=${first}`), { headers: authHeaders(admin) })).json()) as HistoryItem[];
    expect(history.map((h) => h.serviceRecordId)).toContain(past);
    const item = history.find((h) => h.serviceRecordId === past)!;
    expect(item.template).toBe("COLOR");
    expect(item.unavailableProductIds).toEqual([]);

    // AC2: the copy keeps its base.
    const copy = await put(request, first, item.values, { basedOnEntryId: item.entryId });
    expect(copy.status(), await copy.text()).toBe(200);
    expect(((await copy.json()) as RecordView).entries[0].basedOnEntryId).toBe(item.entryId);

    // The ficha being edited is never offered; another template is filtered out.
    const own = (await (await request.get(historyOf(client.id, `?excludeRecordId=${first}`), { headers: authHeaders(admin) })).json()) as HistoryItem[];
    expect(own.map((h) => h.serviceRecordId)).not.toContain(first);
    expect(await (await request.get(historyOf(client.id, "?template=LIBRE"), { headers: authHeaders(admin) })).json()).toEqual([]);
  });

  test("HU-FTE-03 AC6: una base de otra clienta se rechaza", async ({ request }) => {
    const mine = await seedClient(request, admin, `E2E FTE03 mine ${Date.now()}`);
    const theirs = await seedClient(request, admin, `E2E FTE03 theirs ${Date.now()}`);
    const theirRecord = await ficha(request, theirs.id);
    const base = ((await (await put(request, theirRecord, { technique: "De otra" })).json()) as RecordView).entries[0].id;

    const myRecord = await ficha(request, mine.id);
    const res = await put(request, myRecord, { technique: "Copia" }, { basedOnEntryId: base });
    expect(res.status()).toBe(400);
    expect(await res.json()).toEqual({ error: "TECHNICAL_ENTRY_BASE_INVALID" });
  });

  test("HU-FTE-03: la historia de una clienta inexistente o de otro salón es 404 y sin flag es 403", async ({ request }) => {
    const missing = await request.get(historyOf(99999999), { headers: authHeaders(admin) });
    expect(missing.status()).toBe(404);
    expect(await missing.json()).toEqual({ error: "CLIENT_NOT_FOUND" });

    await setTenantFlag(request, TENANT_ID, FLAG, false);
    const off = await request.get(historyOf(1), { headers: authHeaders(admin) });
    expect(off.status()).toBe(403);
    expect(await off.json()).toEqual({ error: "TECHNICAL_RECORD_DISABLED" });
    await setTenantFlag(request, TENANT_ID, FLAG, true);
  });
});
